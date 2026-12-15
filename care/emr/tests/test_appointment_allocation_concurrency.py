from concurrent.futures import ThreadPoolExecutor, wait
from datetime import timedelta
from threading import Event

from django.db import close_old_connections, connections, transaction
from django.test import TransactionTestCase, skipUnlessDBFeature
from django.urls import reverse
from django.utils import timezone
from model_bakery import baker
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from care.emr.api.viewsets.scheduling.availability import lock_create_appointment
from care.emr.api.viewsets.scheduling.booking import TokenBookingViewSet
from care.emr.models import SchedulableResource, TokenBooking, TokenSlot
from care.emr.resources.scheduling.slot.spec import TokenSlotBaseSpec


@skipUnlessDBFeature("has_select_for_update")
class AppointmentAllocationConcurrencyTests(TransactionTestCase):
    def setUp(self):
        self.user = baker.make("users.User", is_superuser=True)
        self.facility = baker.make("facility.Facility", created_by=self.user)
        self.patient = baker.make("emr.Patient")
        self.other_patient = baker.make("emr.Patient")
        self.resource = baker.make(
            "emr.SchedulableResource", facility=self.facility, user=self.user
        )
        schedule = baker.make(
            "emr.Schedule", resource=self.resource, charge_item_definition=None
        )
        self.availability = baker.make(
            "emr.Availability", schedule=schedule, tokens_per_slot=1
        )
        self.slot = baker.make(
            TokenSlot,
            resource=self.resource,
            availability=self.availability,
            start_datetime=timezone.now() + timedelta(hours=1),
            end_datetime=timezone.now() + timedelta(hours=2),
            allocated=0,
        )

    def run_in_another_connection(self, operation):
        close_old_connections()
        try:
            return operation()
        finally:
            connections["default"].close()

    def book(self, slot=None, patient=None):
        return lock_create_appointment(
            slot or self.slot,
            patient or self.patient,
            self.user,
            "Synthetic appointment",
        )

    def cancel(self, booking):
        return TokenBookingViewSet.cancel_appointment_handler(
            booking, {"reason": "cancelled"}, self.user
        )

    def assert_allocation(self, slot, expected):
        slot.refresh_from_db()
        self.assertEqual(slot.allocated, expected)
        self.assertEqual(
            TokenBooking.objects.filter(token_slot=slot)
            .exclude(status__in=["cancelled", "entered_in_error", "rescheduled"])
            .count(),
            expected,
        )

    def test_preloaded_slot_is_refreshed_before_capacity_validation(self):
        stale = TokenSlot.objects.get(pk=self.slot.pk)
        self.book()
        with self.assertRaisesMessage(ValidationError, "Slot is already full"):
            self.book(stale, self.other_patient)
        self.assert_allocation(self.slot, 1)

    def test_waiting_booking_reads_allocation_after_outer_transaction_commits(self):
        stale = TokenSlot.objects.get(pk=self.slot.pk)
        attempted = Event()

        def book_stale():
            with transaction.atomic():
                # Establish the second transaction while the first is uncommitted.
                self.assertEqual(TokenSlot.objects.get(pk=stale.pk).allocated, 0)
                attempted.set()
                return self.book(stale, self.other_patient)

        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                self.book()
                future = executor.submit(self.run_in_another_connection, book_stale)
                self.assertTrue(attempted.wait(timeout=5))
            with self.assertRaisesMessage(ValidationError, "Slot is already full"):
                future.result(timeout=10)
        self.assert_allocation(self.slot, 1)

    def test_repeated_stale_cancellation_does_not_free_a_new_booking(self):
        booking = self.book()
        stale = TokenBooking.objects.select_related("token_slot").get(pk=booking.pk)
        self.cancel(booking)
        self.book(patient=self.other_patient)
        self.cancel(stale)
        self.assert_allocation(self.slot, 1)

    def test_cancellations_refresh_allocation_after_another_transaction(self):
        self.availability.tokens_per_slot = 2
        self.availability.save()
        first = self.book()
        second = self.book(patient=self.other_patient)
        stale = TokenBooking.objects.select_related("token_slot").get(pk=second.pk)
        attempted = Event()

        def cancel_stale():
            with transaction.atomic():
                self.assertEqual(
                    TokenSlot.objects.get(pk=stale.token_slot_id).allocated, 2
                )
                attempted.set()
                return self.cancel(stale)

        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                self.cancel(first)
                future = executor.submit(self.run_in_another_connection, cancel_stale)
                self.assertTrue(attempted.wait(timeout=5))
            future.result(timeout=10)
        self.assert_allocation(self.slot, 0)

    def test_cancellation_uses_current_booking_status(self):
        booking = self.book()
        stale = TokenBooking.objects.get(pk=booking.pk)
        TokenBooking.objects.filter(pk=booking.pk).update(status="in_consultation")
        with self.assertRaisesMessage(ValidationError, "In-Consultation"):
            self.cancel(stale)
        self.assert_allocation(self.slot, 1)

    def reschedule(self, booking, slot):
        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post(
            reverse(
                "appointments-reschedule",
                kwargs={
                    "facility_external_id": self.facility.external_id,
                    "external_id": booking.external_id,
                },
            ),
            {"new_slot": str(slot.external_id), "new_booking_note": "Rescheduled"},
            format="json",
        )
        return response.status_code

    def test_reschedule_to_full_slot_rolls_back_cancellation(self):
        booking = self.book()
        other_slot = baker.make(
            TokenSlot,
            resource=self.resource,
            availability=self.availability,
            start_datetime=self.slot.start_datetime,
            end_datetime=self.slot.end_datetime,
            allocated=0,
        )
        self.book(other_slot, self.other_patient)
        self.assertEqual(self.reschedule(booking, other_slot), 400)
        booking.refresh_from_db()
        self.assertEqual(booking.status, "booked")
        self.assert_allocation(self.slot, 1)
        self.assert_allocation(other_slot, 1)

    def test_opposite_resource_reschedules_keep_both_allocation_counts(self):
        self.availability.tokens_per_slot = 2
        self.availability.save()
        other_resource = baker.make(
            SchedulableResource, facility=self.facility, user=baker.make("users.User")
        )
        other_schedule = baker.make(
            "emr.Schedule", resource=other_resource, charge_item_definition=None
        )
        other_availability = baker.make(
            "emr.Availability", schedule=other_schedule, tokens_per_slot=2
        )
        other_slot = baker.make(
            TokenSlot,
            resource=other_resource,
            availability=other_availability,
            start_datetime=self.slot.start_datetime,
            end_datetime=self.slot.end_datetime,
            allocated=0,
        )
        first = self.book()
        second = self.book(other_slot, self.other_patient)
        with ThreadPoolExecutor(max_workers=2) as executor:
            futures = [
                executor.submit(self.run_in_another_connection, operation)
                for operation in (
                    lambda: self.reschedule(first, other_slot),
                    lambda: self.reschedule(second, self.slot),
                )
            ]
            self.assertEqual(
                [future.result(timeout=15) for future in futures], [200, 200]
            )
        self.assert_allocation(self.slot, 1)
        self.assert_allocation(other_slot, 1)

    def test_cancelled_booking_cannot_be_rescheduled_again(self):
        booking = self.book()
        self.cancel(booking)
        other_slot = baker.make(
            TokenSlot,
            resource=self.resource,
            availability=self.availability,
            start_datetime=self.slot.start_datetime,
            end_datetime=self.slot.end_datetime,
            allocated=0,
        )
        self.assertEqual(self.reschedule(booking, other_slot), 400)
        self.assert_allocation(self.slot, 0)
        self.assert_allocation(other_slot, 0)

    def test_status_update_cannot_reactivate_cancelled_booking(self):
        booking = self.book()
        self.cancel(booking)
        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.put(
            reverse(
                "appointments-detail",
                kwargs={
                    "facility_external_id": self.facility.external_id,
                    "external_id": booking.external_id,
                },
            ),
            {"status": "booked", "note": "Stale update"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        booking.refresh_from_db()
        self.assertEqual(booking.status, "cancelled")
        self.assert_allocation(self.slot, 0)

    def test_slot_response_contains_availability_identity(self):
        self.assertEqual(
            TokenSlotBaseSpec.serialize(self.slot).to_json()["availability"]["id"],
            str(self.availability.external_id),
        )

    def delete_schedule(self):
        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.delete(
            reverse(
                "schedule-detail",
                kwargs={
                    "facility_external_id": self.facility.external_id,
                    "external_id": self.availability.schedule.external_id,
                },
            )
        )
        return response.status_code

    def delete_availability(self):
        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.delete(
            reverse(
                "schedule-availability-detail",
                kwargs={
                    "facility_external_id": self.facility.external_id,
                    "schedule_external_id": self.availability.schedule.external_id,
                    "external_id": self.availability.external_id,
                },
            )
        )
        return response.status_code

    def assert_delete_waits_for_uncommitted_booking(self, delete):
        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                self.book()
                future = executor.submit(self.run_in_another_connection, delete)
                # The delete must not decide while the booking can still commit.
                wait([future], timeout=1)
                self.assertFalse(future.done())
            self.assertEqual(future.result(timeout=10), 400)
        self.assertTrue(TokenSlot.objects.filter(pk=self.slot.pk).exists())
        self.assert_allocation(self.slot, 1)

    def test_availability_delete_waits_for_uncommitted_booking(self):
        self.assert_delete_waits_for_uncommitted_booking(self.delete_availability)

    def test_schedule_delete_waits_for_uncommitted_booking(self):
        self.assert_delete_waits_for_uncommitted_booking(self.delete_schedule)

    def test_booking_waits_for_uncommitted_availability_delete(self):
        stale = TokenSlot.objects.get(pk=self.slot.pk)
        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                self.assertEqual(self.delete_availability(), 204)
                future = executor.submit(
                    self.run_in_another_connection, lambda: self.book(stale)
                )
                wait([future], timeout=1)
                self.assertFalse(future.done())
            with self.assertRaisesMessage(
                ValidationError, "Slot is no longer available"
            ):
                future.result(timeout=10)
        self.assertFalse(TokenBooking.objects.filter(token_slot_id=stale.pk).exists())

    def test_booking_a_removed_slot_is_rejected(self):
        stale = TokenSlot.objects.get(pk=self.slot.pk)
        self.assertEqual(self.delete_schedule(), 204)
        with self.assertRaisesMessage(ValidationError, "Slot is no longer available"):
            self.book(stale)
        self.assertFalse(TokenBooking.objects.filter(token_slot_id=stale.pk).exists())

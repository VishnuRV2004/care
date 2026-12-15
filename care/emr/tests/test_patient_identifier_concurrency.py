from concurrent.futures import ThreadPoolExecutor

from django.db import OperationalError, close_old_connections, connections, transaction
from django.test import TransactionTestCase, skipUnlessDBFeature
from django.urls import reverse
from model_bakery import baker
from rest_framework.test import APIClient

from care.emr.models.patient import Patient, PatientIdentifier, PatientIdentifierConfig


@skipUnlessDBFeature("has_select_for_no_key_update")
class FacilityIdentifierConcurrencyTests(TransactionTestCase):
    def setUp(self):
        self.user = baker.make("users.User", is_superuser=True)
        self.facility = baker.make("facility.Facility", created_by=self.user)
        self.patient = baker.make(Patient)
        self.other_patient = baker.make(Patient)
        self.encounter = baker.make(
            "emr.Encounter", patient=self.patient, facility=self.facility
        )
        self.config = baker.make(
            PatientIdentifierConfig,
            facility=self.facility,
            status="active",
            config={
                "use": "official",
                "system": "synthetic-count-default",
                "required": False,
                "unique": True,
                "regex": "^ID-[0-9]+$",
                "display": "Synthetic identifier",
                "default_value": "f'ID-{patient_count}'",
            },
        )

    def authenticated_client(self):
        client = APIClient()
        client.force_authenticate(user=self.user)
        return client

    def set_default(self):
        return self.authenticated_client().post(
            reverse(
                "encounter-set-facility-identifier",
                kwargs={
                    "external_id": self.encounter.external_id,
                },
            ),
            {"identifier": str(self.config.external_id), "set_default": True},
            format="json",
        )

    def create_encounter(self):
        return self.authenticated_client().post(
            reverse("encounter-list"),
            {
                "patient": str(self.other_patient.external_id),
                "facility": str(self.facility.external_id),
                "status": "in_progress",
                "encounter_class": "imp",
                "priority": "elective",
            },
            format="json",
        )

    def run_with_lock_timeout(self, operation):
        close_old_connections()
        try:
            with connections["default"].cursor() as cursor:
                cursor.execute("SET lock_timeout = '250ms'")
            return operation()
        finally:
            connections["default"].close()

    def assert_distinct_cached_defaults(self, first_patient, second_patient):
        identifiers = PatientIdentifier.objects.filter(config=self.config)
        self.assertEqual(identifiers.count(), 2)
        self.assertEqual(identifiers.get(patient=first_patient).value, "ID-0")
        self.assertEqual(identifiers.get(patient=second_patient).value, "ID-1")
        for patient in (first_patient, second_patient):
            patient.refresh_from_db()
            self.assertEqual(
                [
                    item["value"]
                    for item in patient.facility_identifiers[str(self.facility.pk)]
                    if item["config"] == str(self.config.external_id)
                ],
                [identifiers.get(patient=patient).value],
            )

    def assert_competing_writer_waits(self, first, second):
        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                response = first()
                self.assertEqual(response.status_code, 200, response.data)
                future = executor.submit(self.run_with_lock_timeout, second)
                # The competing real API writer must wait for the outer commit.
                with self.assertRaises(OperationalError) as raised:
                    future.result(timeout=10)
                self.assertIn("lock timeout", str(raised.exception))
            response = second()
            self.assertEqual(response.status_code, 200, response.data)

    def test_encounter_creation_waits_for_uncommitted_identifier_default(self):
        self.assert_competing_writer_waits(self.set_default, self.create_encounter)
        self.assert_distinct_cached_defaults(self.patient, self.other_patient)

    def test_identifier_default_waits_for_uncommitted_encounter_creation(self):
        self.assert_competing_writer_waits(self.create_encounter, self.set_default)
        self.assert_distinct_cached_defaults(self.other_patient, self.patient)

    def test_encounter_default_validates_uniqueness(self):
        PatientIdentifier.objects.create(
            patient=self.patient,
            facility=self.facility,
            config=self.config,
            value="ID-1",
        )
        response = self.create_encounter()
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(
            PatientIdentifier.objects.filter(
                patient=self.other_patient, config=self.config
            ).exists()
        )
        self.assertEqual(
            PatientIdentifier.objects.filter(config=self.config).count(), 1
        )

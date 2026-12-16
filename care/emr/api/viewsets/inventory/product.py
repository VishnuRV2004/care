from django_filters import rest_framework as filters
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.filters import OrderingFilter

from care.emr.api.viewsets.base import (
    EMRBaseViewSet,
    EMRCreateMixin,
    EMRListMixin,
    EMRRetrieveMixin,
    EMRUpdateMixin,
    EMRUpsertMixin,
)
from care.emr.models.product import Product
from care.emr.resources.inventory.product.spec import (
    EXPIRY_REQUIRED_PRODUCT_TYPES,
    ProductReadSpec,
    ProductStatusOptions,
    ProductUpdateSpec,
    ProductWriteSpec,
)
from care.facility.models.facility import Facility
from care.security.authorization.base import AuthorizationController
from care.utils.shortcuts import get_object_or_404


class ProductFilters(filters.FilterSet):
    status = filters.CharFilter(lookup_expr="iexact")
    facility = filters.UUIDFilter(field_name="facility__external_id")
    product_knowledge = filters.CharFilter(
        lookup_expr="iexact", field_name="product_knowledge__slug"
    )
    batch_number = filters.CharFilter(
        lookup_expr="iexact", field_name="batch__lot_number"
    )


class ProductViewSet(
    EMRCreateMixin,
    EMRRetrieveMixin,
    EMRUpdateMixin,
    EMRListMixin,
    EMRUpsertMixin,
    EMRBaseViewSet,
):
    database_model = Product
    pydantic_model = ProductWriteSpec
    pydantic_update_model = ProductUpdateSpec
    pydantic_read_model = ProductReadSpec
    filterset_class = ProductFilters
    filter_backends = [filters.DjangoFilterBackend, OrderingFilter]
    ordering_fields = ["created_date", "modified_date"]

    def get_facility_obj(self):
        return get_object_or_404(
            Facility, external_id=self.kwargs["facility_external_id"]
        )

    def validate_charge_item_definition(self, instance):
        if (
            instance.charge_item_definition
            and instance.charge_item_definition.facility != instance.facility
        ):
            raise ValidationError("Invalid Charge Item")

    def validate_data(self, instance, model_obj=None):
        if model_obj is None:
            # Creation is not checked here: stock receiving asks for the date
            # itself, and corrections of older deliveries may carry products
            # that never had one.
            return
        self.validate_expiration_date_update(instance, model_obj)

    def validate_expiration_date_update(self, instance, product):
        if (
            instance.expiration_date is not None
            or product.product_knowledge.product_type
            not in EXPIRY_REQUIRED_PRODUCT_TYPES
        ):
            return
        if product.expiration_date is not None:
            if "expiration_date" in instance.model_fields_set:
                raise ValidationError(
                    "The expiry date of a medication or nutritional product "
                    "cannot be removed"
                )
            return
        # Undated products of these types predate this rule. They stay editable
        # and can be retired, but cannot be put back into use without a date.
        if (
            instance.status == ProductStatusOptions.active
            and product.status != ProductStatusOptions.active.value
        ):
            raise ValidationError(
                "An expiry date is required to activate a medication or "
                "nutritional product"
            )

    def perform_create(self, instance):
        instance.facility = self.get_facility_obj()
        self.validate_charge_item_definition(instance)
        if (
            instance.product_knowledge
            and instance.product_knowledge.facility
            and instance.product_knowledge.facility != instance.facility
        ):
            raise ValidationError("Invalid Product Knowledge")
        super().perform_create(instance)

    def perform_update(self, instance):
        self.validate_charge_item_definition(instance)
        return super().perform_update(instance)

    def authorize_create(self, instance):
        facility = self.get_facility_obj()
        if not AuthorizationController.call(
            "can_write_facility_product", self.request.user, facility
        ):
            raise PermissionDenied("Cannot write product")

    def authorize_update(self, request_obj, model_instance):
        return self.authorize_create(model_instance)

    def get_queryset(self):
        facility = self.get_facility_obj()
        queryset = super().get_queryset().filter(facility=facility)
        if self.action in ["list", "retrieve"] and not AuthorizationController.call(
            "can_list_facility_product", self.request.user, facility
        ):
            raise PermissionDenied("Cannot list products")
        return queryset

    def get_serializer_create_context(self):
        return {"facility": self.get_facility_obj()}

from django.db import transaction
from rest_framework.exceptions import ValidationError

from care.emr.models.patient import Patient, PatientIdentifier, PatientIdentifierConfig
from care.emr.utils.expression_evaluator import evaluate_expression
from care.utils.time_util import care_now


def evaluate_patient_default_expression(config, expression: str):
    context = {
        "patient_count": PatientIdentifier.objects.filter(
            config=config,
        ).count(),
        "current_year_yyyy": care_now().year,
        "current_year_yy": care_now().year % 100,
    }
    return evaluate_expression(expression, context)


def evaluate_patient_dummy_expression(expression):
    dummy_context = {
        "patient_count": 100,
        "current_year_yyyy": 2025,
        "current_year_yy": 25,
    }
    return evaluate_expression(expression, dummy_context)


def evaluate_patient_instance_default_values(patient):
    from care.emr.resources.patient_identifier.spec import PatientIdentifierStatus

    for config in PatientIdentifierConfig.objects.filter(
        facility__isnull=True, status=PatientIdentifierStatus.active.value
    ).exclude(
        id__in=PatientIdentifier.objects.filter(patient=patient).values("config_id")
    ):
        if config.config.get("default_value"):
            PatientIdentifier.objects.create(
                patient=patient,
                config=config,
                value=evaluate_patient_default_expression(
                    config, config.config.get("default_value")
                ),
            )


def evaluate_patient_facility_default_values(patient, facility):
    from care.emr.resources.patient.spec import validate_identifier_config
    from care.emr.resources.patient_identifier.spec import PatientIdentifierStatus

    with transaction.atomic():
        # Take every config lock before the patient lock. Other identifier writers
        # use this same order, and cache writes must start from a fresh patient.
        configs = list(
            PatientIdentifierConfig.objects.select_for_update(no_key=True)
            .filter(facility=facility, status=PatientIdentifierStatus.active.value)
            .order_by("pk")
        )
        patient = Patient.objects.select_for_update(no_key=True).get(pk=patient.pk)
        existing_configs = set(
            PatientIdentifier.objects.filter(patient=patient).values_list(
                "config_id", flat=True
            )
        )
        for config in configs:
            expression = config.config.get("default_value")
            if config.pk in existing_configs or not expression:
                continue
            value = evaluate_patient_default_expression(config, expression)
            if value is not None:
                value = str(value)
            if not value:
                raise ValidationError({"value": "Default value cannot be empty"})
            try:
                validate_identifier_config(
                    {"config": config.config, "config_obj": config}, value, patient
                )
            except ValueError as e:
                raise ValidationError({"value": str(e)}) from e
            PatientIdentifier.objects.create(
                facility=facility, patient=patient, config=config, value=value
            )
        return patient

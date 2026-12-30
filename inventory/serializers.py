
import copy

from rest_framework import serializers
from pathlib import Path
from .models import Machine, Product, StockTransaction, ActivityLog


def check_image(value):
    """Limit size and require the extension to match the real image format."""
    if not value:
        return value
    if value.size > 5 * 1024 * 1024:
        raise serializers.ValidationError("Image size must be 5 MB or less.")
    formats = {".jpg": "JPEG", ".jpeg": "JPEG", ".png": "PNG", ".webp": "WEBP", ".gif": "GIF"}
    expected = formats.get(Path(value.name).suffix.lower())
    detected = getattr(getattr(value, "image", None), "format", None)
    if not expected or (detected and detected != expected):
        raise serializers.ValidationError("Use a valid JPG, PNG, WebP, or GIF image.")
    return value


class AdminImageMixin:
    """Only staff may add, replace or remove inventory images."""

    def validate_image(self, value):
        return check_image(value)

    def validate(self, attrs):
        if "image" in attrs or attrs.get("remove_image"):
            request = self.context.get("request")
            if not (request and request.user.is_staff):
                raise serializers.ValidationError(
                    {"image": "Only administrators can change images."}
                )
        return super().validate(attrs)


class MachineSerializer(AdminImageMixin, serializers.ModelSerializer):
    spare_part_count = serializers.IntegerField(read_only=True)
    available_quantity = serializers.IntegerField(read_only=True)

    remove_image = serializers.BooleanField(
        required=False,
        write_only=True,
        default=False
    )

    class Meta:
        model = Machine
        fields = [
            "id", "code", "name", "description",
            "image", "remove_image",
            "spare_part_count", "available_quantity"
        ]

    def to_internal_value(self, data):
        data = copy.copy(data)  # deepcopy fails on large uploads

        if isinstance(data.get("code"), str):
            data["code"] = data["code"].strip().upper()

        return super().to_internal_value(data)

    def create(self, validated_data):
        validated_data.pop("remove_image", None)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        remove_image = validated_data.pop("remove_image", False)
        old_image = instance.image

        if remove_image:
            validated_data["image"] = None

        updated = super().update(instance, validated_data)

        if old_image and (
            remove_image
            or (
                updated.image
                and old_image.name != updated.image.name
            )
        ):
            old_image.storage.delete(old_image.name)

        return updated


class ProductSerializer(AdminImageMixin, serializers.ModelSerializer):
    machine_id = serializers.PrimaryKeyRelatedField(
        source="machine",
        queryset=Machine.objects.all()
    )

    remove_image = serializers.BooleanField(
        required=False,
        write_only=True,
        default=False
    )

    class Meta:
        model = Product
        fields = [
            "id", "name", "sku", "machine_id",
            "specification", "rack_number", "shelf_number",
            "bin_location", "price", "quantity", "minimum",
            "image", "remove_image",
        ]

    def to_internal_value(self, data):
        data = copy.copy(data)  # deepcopy fails on large uploads

        if isinstance(data.get("sku"), str):
            data["sku"] = data["sku"].strip().upper()

        return super().to_internal_value(data)

    def validate_quantity(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError(
                "Quantity cannot be negative."
            )
        return value

    def validate_minimum(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError(
                "Minimum stock cannot be negative."
            )
        return value

    def validate(self, attrs):
        machine = attrs.get("machine")

        if (
            self.instance
            and machine
            and machine.pk != self.instance.machine_id
            and self.instance.transactions.exists()
        ):
            raise serializers.ValidationError({
                "machine_id": (
                    "A spare part with stock history cannot be "
                    "moved to another machine."
                )
            })

        return super().validate(attrs)

    def create(self, validated_data):
        validated_data.pop("remove_image", None)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        remove_image = validated_data.pop("remove_image", False)
        old_image = instance.image

        if remove_image:
            validated_data["image"] = None

        updated = super().update(instance, validated_data)

        if old_image and (
            remove_image
            or (
                updated.image
                and old_image.name != updated.image.name
            )
        ):
            old_image.storage.delete(old_image.name)

        return updated


class StockTransactionSerializer(serializers.ModelSerializer):
    machine_id = serializers.PrimaryKeyRelatedField(
        source="machine",
        queryset=Machine.objects.all(),
        write_only=True,
        required=False
    )

    product_id = serializers.PrimaryKeyRelatedField(
        source="product",
        queryset=Product.objects.select_related("machine"),
        write_only=True
    )

    machine = serializers.CharField(
        source="machine.name",
        read_only=True
    )

    product_name = serializers.CharField(
        source="product.name",
        read_only=True
    )

    product_sku = serializers.CharField(
        source="product.sku",
        read_only=True
    )

    type = serializers.CharField(source="transaction_type")

    date = serializers.DateTimeField(
        source="created_at",
        read_only=True
    )

    class Meta:
        model = StockTransaction
        fields = [
            "id", "date", "created_at",
            "machine_id", "product_id",
            "machine", "product_name", "product_sku",
            "type", "quantity",
        ]
        read_only_fields = [
            "id", "created_at", "machine",
            "product_name", "product_sku"
        ]

    # Accept both "type" and "transaction_type"
    def to_internal_value(self, data):
        data = copy.copy(data)  # deepcopy fails on large uploads

        if not data.get("type") and data.get("transaction_type"):
            data["type"] = data["transaction_type"]

        return super().to_internal_value(data)

    def validate(self, attrs):
        product = attrs.get("product")
        machine = attrs.get("machine") or (
            product.machine if product else None
        )

        if product and machine and product.machine_id != machine.id:
            raise serializers.ValidationError(
                "The selected spare part does not belong "
                "to the selected machine."
            )

        attrs["machine"] = machine
        return attrs


class ActivityLogSerializer(serializers.ModelSerializer):
    employee_name = serializers.SerializerMethodField()

    employee_username = serializers.CharField(
        source="employee.username",
        read_only=True
    )

    class Meta:
        model = ActivityLog
        fields = [
            "id",
            "employee_name",
            "employee_username",
            "action",
            "item_type",
            "item_name",
            "previous_values",
            "new_values",
            "created_at",
        ]

        read_only_fields = fields

    def get_employee_name(self, obj):
        full_name = obj.employee.get_full_name().strip()
        return full_name or obj.employee.username

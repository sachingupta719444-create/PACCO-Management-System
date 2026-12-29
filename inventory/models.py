from django.conf import settings
from django.db import models


class Machine(models.Model):
    code = models.CharField(max_length=80, unique=True)
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True)

    image = models.ImageField(
        upload_to="machines/",
        blank=True,
        null=True
    )

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return f"{self.name} ({self.code})"


class Product(models.Model):
    sku = models.CharField(max_length=80, unique=True)
    name = models.CharField(max_length=200)

    machine = models.ForeignKey(
        Machine,
        on_delete=models.PROTECT,
        related_name="products"
    )

    specification = models.CharField(
        max_length=255,
        blank=True
    )

    rack_number = models.CharField(
        max_length=80,
        blank=True
    )

    shelf_number = models.CharField(
        max_length=80,
        blank=True
    )

    bin_location = models.CharField(
        max_length=80,
        blank=True
    )

    price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=0
    )

    quantity = models.PositiveIntegerField(
        null=True,
        blank=True
    )

    minimum = models.PositiveIntegerField(
        null=True,
        blank=True
    )

    # Individual image for each spare part
    image = models.ImageField(
        upload_to="products/",
        blank=True,
        null=True
    )

    class Meta:
        ordering = ["sku"]

    def __str__(self):
        return f"{self.name} ({self.sku})"


class StockTransaction(models.Model):

    INWARD = "Inward"
    OUTWARD = "Outward"

    TYPE_CHOICES = [
        (INWARD, "Stock Inward"),
        (OUTWARD, "Stock Outward")
    ]

    machine = models.ForeignKey(
        Machine,
        on_delete=models.PROTECT,
        related_name="transactions"
    )

    product = models.ForeignKey(
        Product,
        on_delete=models.PROTECT,
        related_name="transactions"
    )

    transaction_type = models.CharField(
        max_length=10,
        choices=TYPE_CHOICES
    )

    quantity = models.PositiveIntegerField()

    created_at = models.DateTimeField(
        auto_now_add=True
    )

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return (
            f"{self.transaction_type}: "
            f"{self.product.sku} x {self.quantity}"
        )


class ActivityLog(models.Model):

    ACTION_CHOICES = [
        ("Created", "Created"),
        ("Updated", "Updated"),
        ("Deleted", "Deleted"),
        ("Inward", "Stock Inward"),
        ("Outward", "Stock Outward"),
        ("Image Added", "Image Added"),
        ("Image Removed", "Image Removed"),
        ("Image Replaced", "Image Replaced"),
    ]

    employee = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="pacco_activity_logs"
    )

    action = models.CharField(
        max_length=20,
        choices=ACTION_CHOICES
    )

    item_type = models.CharField(
        max_length=50
    )

    item_name = models.CharField(
        max_length=255
    )

    previous_values = models.JSONField(
        blank=True,
        null=True
    )

    new_values = models.JSONField(
        blank=True,
        null=True
    )

    created_at = models.DateTimeField(
        auto_now_add=True
    )

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "Activity History"
        verbose_name_plural = "Activity History"

    def __str__(self):
        return (
            f"{self.employee.username} - "
            f"{self.action} - {self.item_name}"
        )


class WebsiteVisit(models.Model):

    employee = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="pacco_website_visits"
    )

    visited_at = models.DateTimeField(
        auto_now_add=True,
        db_index=True
    )

    class Meta:
        ordering = ["-visited_at"]

    def __str__(self):
        return (
            f"{self.employee.username} - "
            f"{self.visited_at}"
        )
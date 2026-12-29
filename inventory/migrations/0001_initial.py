# Generated manually from the existing inventory models. Applying this migration
# creates only the inventory_* tables; it does not overwrite existing tables.
import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True

    dependencies = []

    operations = [
        migrations.CreateModel(
            name="Machine",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("code", models.CharField(max_length=80, unique=True)),
                ("name", models.CharField(max_length=150)),
                ("description", models.TextField(blank=True)),
            ],
            options={"ordering": ["name"]},
        ),
        migrations.CreateModel(
            name="Product",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("sku", models.CharField(max_length=80, unique=True)),
                ("name", models.CharField(max_length=200)),
                ("specification", models.CharField(blank=True, max_length=255)),
                ("rack_number", models.CharField(blank=True, max_length=80)),
                ("shelf_number", models.CharField(blank=True, max_length=80)),
                ("bin_location", models.CharField(blank=True, max_length=80)),
                ("price", models.DecimalField(decimal_places=2, default=0, max_digits=12)),
                ("quantity", models.PositiveIntegerField(blank=True, null=True)),
                ("minimum", models.PositiveIntegerField(blank=True, null=True)),
                ("machine", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="products", to="inventory.machine")),
            ],
            options={"ordering": ["sku"]},
        ),
        migrations.CreateModel(
            name="StockTransaction",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("transaction_type", models.CharField(choices=[("Inward", "Stock Inward"), ("Outward", "Stock Outward")], max_length=10)),
                ("quantity", models.PositiveIntegerField()),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("machine", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="transactions", to="inventory.machine")),
                ("product", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="transactions", to="inventory.product")),
            ],
            options={"ordering": ["-created_at"]},
        ),
    ]

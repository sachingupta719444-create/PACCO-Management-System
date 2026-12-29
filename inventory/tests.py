from io import StringIO
from pathlib import Path
from unittest import skipUnless
from tempfile import NamedTemporaryFile

from django.contrib.auth.models import User
from django.contrib.staticfiles.storage import staticfiles_storage
from django.core.management import call_command, get_commands
from django.test import TransactionTestCase, override_settings
from rest_framework.test import APITestCase
from rest_framework import status

from .models import Machine, Product


class InventoryApiTests(APITestCase):
    def setUp(self):
        user = User.objects.create_superuser("tester", password="test-only")
        self.client.force_login(user)
        self.machine = Machine.objects.create(code="FR900", name="FR-900")
        self.product = Product.objects.create(
            sku="PAC-001", name="Middle Gear", machine=self.machine, quantity=10, minimum=3
        )

    def test_machine_and_product_crud_and_duplicate_prevention(self):
        response = self.client.post("/api/machines/", {"code": "fr770", "name": "FR-770"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["code"], "FR770")

        response = self.client.post("/api/machines/", {"code": "FR770", "name": "Duplicate"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        response = self.client.post("/api/products/", {
            "sku": "pac-002", "name": "Heater", "machine_id": self.machine.id, "quantity": 2,
        }, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["sku"], "PAC-002")

        response = self.client.get(f"/api/products/?machine={self.machine.id}&search=gear")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)

    def test_inward_and_outward_update_stock_and_dashboard(self):
        inward = self.client.post("/api/transactions/record/", {
            "machine_id": self.machine.id, "product_id": self.product.id, "type": "Inward", "quantity": 5,
        }, format="json")
        self.assertEqual(inward.status_code, status.HTTP_201_CREATED)
        self.product.refresh_from_db()
        self.assertEqual(self.product.quantity, 15)

        outward = self.client.post("/api/transactions/record/", {
            "product_id": self.product.id, "type": "Outward", "quantity": 4,
        }, format="json")
        self.assertEqual(outward.status_code, status.HTTP_201_CREATED)
        self.product.refresh_from_db()
        self.assertEqual(self.product.quantity, 11)

        dashboard = self.client.get("/api/dashboard/")
        self.assertEqual(dashboard.status_code, status.HTTP_200_OK)
        self.assertEqual(dashboard.data["available_stock"], 11)
        self.assertEqual(dashboard.data["total_outward"], 4)

    def test_outward_cannot_exceed_available_stock(self):
        response = self.client.post("/api/transactions/record/", {
            "product_id": self.product.id, "type": "Outward", "quantity": 11,
        }, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.product.refresh_from_db()
        self.assertEqual(self.product.quantity, 10)

    def test_html_and_json_responses_use_utf8(self):
        home = self.client.get("/")
        self.assertEqual(home.status_code, status.HTTP_200_OK)
        self.assertEqual(home.charset, "utf-8")
        self.assertIn("🏠 Dashboard", home.content.decode("utf-8"))
        self.assertIn("inventory/frontend-api-v2-fixed", home.content.decode("utf-8"))

        machine = Machine.objects.create(code="UTF8", name="Machine ✓")
        response = self.client.get("/api/machines/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response["Content-Type"], "application/json")
        self.assertIn("Machine ✓", response.content.decode("utf-8"))


class AccessTests(APITestCase):
    def test_signed_out_visitors_are_blocked(self):
        self.assertEqual(self.client.get("/").status_code, 302)
        self.assertEqual(self.client.get("/media/products/a.png").status_code, 302)
        self.assertEqual(self.client.get("/api/products/").status_code, 403)

    @override_settings(DEBUG=False)
    def test_missing_static_file_does_not_break_pages(self):
        url = staticfiles_storage.url("inventory/images/not-there.jpeg")
        self.assertTrue(url.endswith("not-there.jpeg"))


# The import command holds company data and is not in the repository.
@skipUnless(
    "import_pacco_initial_inventory" in get_commands(),
    "initial import command is not available",
)
class InitialImportCommandTests(TransactionTestCase):
    def test_preview_then_guarded_import(self):
        preview = StringIO()
        call_command("import_pacco_initial_inventory", "--preview", stdout=preview)
        self.assertIn("machines=2, products=31", preview.getvalue())
        self.assertEqual(Machine.objects.count(), 0)
        self.assertEqual(Product.objects.count(), 0)

        with NamedTemporaryFile(suffix=".sql", delete=False) as backup:
            backup.write(b"-- isolated test backup\n")
            backup_path = Path(backup.name)
        self.addCleanup(backup_path.unlink, missing_ok=True)

        output = StringIO()
        call_command(
            "import_pacco_initial_inventory",
            "--commit",
            "--backup-file", str(backup_path),
            stdout=output,
        )
        self.assertIn("Import succeeded", output.getvalue())
        self.assertEqual(Machine.objects.count(), 2)
        self.assertEqual(Product.objects.count(), 31)

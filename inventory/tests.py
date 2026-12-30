from io import BytesIO, StringIO
from pathlib import Path
import zipfile
from unittest import skipUnless
from tempfile import NamedTemporaryFile, TemporaryDirectory

from django.conf import settings
from django.contrib.auth.models import User
from django.contrib.staticfiles.storage import staticfiles_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import CommandError, call_command, get_commands
from django.test import TransactionTestCase, override_settings
from rest_framework.test import APITestCase
from rest_framework import status
from PIL import Image

from .models import ActivityLog, Machine, Product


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


class ImagePermissionAndUploadTests(APITestCase):
    def setUp(self):
        media = TemporaryDirectory()
        self.addCleanup(media.cleanup)
        override = override_settings(MEDIA_ROOT=media.name)
        override.enable()
        self.addCleanup(override.disable)
        self.admin = User.objects.create_user("admin", password="test-only", is_staff=True)
        self.machine = Machine.objects.create(code="FR900", name="FR-900")
        self.product = Product.objects.create(
            sku="PAC-001", name="Middle Gear", machine=self.machine, quantity=10
        )
        self.url = f"/api/products/{self.product.id}/"

    def upload(self, name="part.png", data=None):
        if data is None:
            buffer = BytesIO()
            Image.new("RGB", (4, 4)).save(buffer, "PNG")
            data = buffer.getvalue()
        return self.client.patch(self.url, {"image": SimpleUploadedFile(name, data)}, format="multipart")

    def test_staff_upload_retain_replace_and_remove(self):
        self.client.force_login(self.admin)
        self.assertEqual(self.upload().status_code, 200)
        self.product.refresh_from_db()
        first = self.product.image.name
        self.assertTrue(self.product.image.storage.exists(first))

        self.client.patch(self.url, {"name": "Middle Gear"}, format="json")
        self.product.refresh_from_db()
        self.assertEqual(self.product.image.name, first)

        self.assertEqual(self.upload("other.png").status_code, 200)
        self.product.refresh_from_db()
        self.assertNotEqual(self.product.image.name, first)
        self.assertFalse(self.product.image.storage.exists(first))

        self.assertEqual(self.client.patch(self.url, {"image": None}, format="json").status_code, 200)
        self.product.refresh_from_db()
        self.assertFalse(self.product.image)

    def test_replacement_is_returned_and_logged(self):
        self.client.force_login(self.admin)
        self.upload()
        response = self.upload("other.png")
        self.assertTrue(response.data["image"])
        actions = list(ActivityLog.objects.values_list("action", flat=True))
        self.assertIn("Image Replaced", actions)
        self.assertNotIn("Image Removed", actions)

    def test_upload_larger_than_memory_limit(self):
        self.client.force_login(self.admin)
        buffer = BytesIO()
        Image.new("RGB", (4, 4)).save(buffer, "PNG")
        padded = buffer.getvalue() + b"0" * (3 * 1024 * 1024)
        self.assertEqual(self.upload(data=padded).status_code, 200)

    def test_invalid_files_are_rejected(self):
        self.client.force_login(self.admin)
        self.assertEqual(self.upload(data=b"not an image").status_code, 400)
        self.assertEqual(self.upload("wrong-extension.jpg").status_code, 400)
        self.assertEqual(self.upload(data=b"0" * (5 * 1024 * 1024 + 1)).status_code, 400)

    def test_non_staff_cannot_change_images_but_can_edit_parts(self):
        self.client.force_login(User.objects.create_user("worker", password="test-only"))
        self.assertEqual(self.upload().status_code, 400)
        for body in ({"image": None}, {"remove_image": True}):
            self.assertEqual(self.client.patch(self.url, body, format="json").status_code, 400)
        response = self.client.patch(self.url, {"rack_number": "R1"}, format="json")
        self.assertEqual(response.status_code, 200)


@skipUnless((Path(settings.BASE_DIR) / "PACCO-Images.zip").exists(), "image archive not present")
class ImageImportCommandTests(APITestCase):
    def test_dry_run_then_commit_is_idempotent(self):
        media = TemporaryDirectory()
        self.addCleanup(media.cleanup)
        override = override_settings(MEDIA_ROOT=media.name)
        override.enable()
        self.addCleanup(override.disable)
        first = Machine.objects.create(code="FR-900-12345678", name="FR-900")
        Machine.objects.create(code="FR770", name="FR-770")
        for number in range(1, 32):
            Product.objects.create(sku=f"PAC-{number:03}", name=f"Part {number}", machine=first, quantity=number)

        output = StringIO()
        call_command("import_pacco_images", stdout=output)
        self.assertIn("linked=33, skipped=0, failed=0", output.getvalue())
        self.assertFalse(Product.objects.exclude(image="").exclude(image=None).exists())

        with NamedTemporaryFile(suffix=".sql", delete=False) as backup:
            backup.write(b"-- test backup\n")
        self.addCleanup(Path(backup.name).unlink)
        for expected in ("linked=33, skipped=0", "linked=0, skipped=33"):
            output = StringIO()
            call_command("import_pacco_images", "--commit", "--backup-file", backup.name, stdout=output)
            self.assertIn(expected, output.getvalue())

        with zipfile.ZipFile(Path(settings.BASE_DIR) / "PACCO-Images.zip") as archive:
            for item in [*Product.objects.all(), *Machine.objects.all()]:
                key = getattr(item, "sku", None) or item.name.replace("-", "")
                member = next(n for n in archive.namelist() if key in n)
                with item.image.open("rb") as stored:
                    self.assertEqual(stored.read(), archive.read(member))

        for product in Product.objects.all():
            self.assertIn(product.sku, product.image.name)
            self.assertEqual(product.quantity, int(product.sku[-3:]))
        for machine in Machine.objects.all():
            self.assertIn(machine.name.replace("-", ""), machine.image.name)

    def test_commit_changes_nothing_if_any_file_fails(self):
        media = TemporaryDirectory()
        self.addCleanup(media.cleanup)
        override = override_settings(MEDIA_ROOT=media.name)
        override.enable()
        self.addCleanup(override.disable)
        machine = Machine.objects.create(code="FR900", name="FR-900")
        product = Product.objects.create(sku="PAC-001", name="Middle Gear", machine=machine)

        with NamedTemporaryFile(suffix=".sql", delete=False) as backup:
            backup.write(b"-- test backup\n")
        self.addCleanup(Path(backup.name).unlink)
        with self.assertRaises(CommandError):
            call_command("import_pacco_images", "--commit", "--backup-file", backup.name, stdout=StringIO())
        product.refresh_from_db()
        self.assertFalse(product.image)

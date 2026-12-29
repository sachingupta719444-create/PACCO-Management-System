from datetime import datetime, time, timedelta

from django.contrib.auth.views import LoginView
from django.contrib.auth.signals import user_logged_in
from django.dispatch import receiver
from django.utils import timezone

from django.db import transaction
from django.db.models import Count, Sum, Q, F, Max

from rest_framework import viewsets, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAdminUser
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser

from .models import (
    Machine,
    Product,
    StockTransaction,
    ActivityLog,
    WebsiteVisit,
)

from .serializers import (
    MachineSerializer,
    ProductSerializer,
    StockTransactionSerializer,
    ActivityLogSerializer,
)


# ==================================================
# WEBSITE LOGIN TRACKING SIGNAL
# ==================================================

@receiver(
    user_logged_in,
    dispatch_uid="pacco_website_visit_tracking"
)
def record_website_visit(sender, request, user, **kwargs):
    """
    Record one visit after every successful login.

    Supports:
    - PACCO employee login
    - Django Admin login

    Page refreshes do not create additional visits.
    """

    WebsiteVisit.objects.create(
        employee=user
    )


# ==================================================
# ACTIVITY HISTORY HELPERS
# ==================================================

def machine_values(machine):
    """
    Return machine information without its image.

    Image information is stored separately in image history.
    """

    return {
        "code": machine.code,
        "name": machine.name,
        "description": machine.description,
    }


def product_values(product):
    """
    Return spare-part information without its image.

    Image information is stored separately in image history.
    """

    return {
        "name": product.name,
        "sku": product.sku,
        "machine_id": product.machine_id,
        "machine_name": product.machine.name,
        "specification": product.specification,
        "rack_number": product.rack_number,
        "shelf_number": product.shelf_number,
        "bin_location": product.bin_location,
        "price": str(product.price),
        "quantity": product.quantity,
        "minimum": product.minimum,
    }


def record_activity(
    employee,
    action,
    item_type,
    item_name,
    previous_values=None,
    new_values=None,
):
    """
    Save an ordinary inventory or machine activity record.
    """

    ActivityLog.objects.create(
        employee=employee,
        action=action,
        item_type=item_type,
        item_name=item_name,
        previous_values=previous_values,
        new_values=new_values,
    )


def record_image_change(
    employee,
    item_type,
    item_name,
    previous_image=None,
    new_image=None,
):
    """
    Save image changes as separate activity records.

    Supported events:
    - Image Added
    - Image Removed
    - Image Replaced

    Only image filenames are stored in this record.
    """

    if previous_image == new_image:
        return

    if not previous_image and new_image:
        action = "Image Added"

    elif previous_image and not new_image:
        action = "Image Removed"

    else:
        action = "Image Replaced"

    record_activity(
        employee=employee,
        action=action,
        item_type=item_type,
        item_name=item_name,
        previous_values=(
            {"image": previous_image}
            if previous_image else None
        ),
        new_values=(
            {"image": new_image}
            if new_image else None
        ),
    )


# ==================================================
# MACHINE API
# ==================================================

class MachineViewSet(viewsets.ModelViewSet):

    queryset = Machine.objects.annotate(
        spare_part_count=Count("products", distinct=True),
        available_quantity=Sum("products__quantity"),
    )

    serializer_class = MachineSerializer

    parser_classes = [
        MultiPartParser,
        FormParser,
        JSONParser,
    ]

    def perform_create(self, serializer):
        """
        Create a machine and record its details.

        If an image is uploaded, create a separate
        image-history record.
        """

        machine = serializer.save()

        item_name = f"{machine.name} ({machine.code})"

        # Ordinary machine creation history.
        record_activity(
            employee=self.request.user,
            action="Created",
            item_type="Machine",
            item_name=item_name,
            new_values=machine_values(machine),
        )

        # Separate image history.
        if machine.image:
            record_image_change(
                employee=self.request.user,
                item_type="Machine",
                item_name=item_name,
                previous_image=None,
                new_image=machine.image.name,
            )

    def perform_update(self, serializer):
        """
        Update machine details and detect image changes.
        """

        old_machine = serializer.instance

        previous_values = machine_values(old_machine)

        previous_image = (
            old_machine.image.name
            if old_machine.image else None
        )

        machine = serializer.save()

        new_values = machine_values(machine)

        new_image = (
            machine.image.name
            if machine.image else None
        )

        item_name = f"{machine.name} ({machine.code})"

        # Record ordinary machine changes only when
        # non-image machine details have changed.
        if previous_values != new_values:
            record_activity(
                employee=self.request.user,
                action="Updated",
                item_type="Machine",
                item_name=item_name,
                previous_values=previous_values,
                new_values=new_values,
            )

        # Record image changes separately.
        record_image_change(
            employee=self.request.user,
            item_type="Machine",
            item_name=item_name,
            previous_image=previous_image,
            new_image=new_image,
        )

    def destroy(self, request, *args, **kwargs):
        """
        Prevent deleting machines that still contain spare parts.
        """

        machine = self.get_object()

        if machine.products.exists():
            return Response(
                {
                    "detail": (
                        "Cannot delete a machine while spare parts "
                        "are assigned to it. Move or delete those "
                        "spare parts first."
                    )
                },
                status=status.HTTP_409_CONFLICT,
            )

        return super().destroy(request, *args, **kwargs)

    def perform_destroy(self, instance):
        """
        Record machine deletion and image removal separately.
        """

        previous_values = machine_values(instance)

        previous_image = (
            instance.image.name
            if instance.image else None
        )

        item_name = f"{instance.name} ({instance.code})"

        with transaction.atomic():

            # Record image removal if the machine has an image.
            if previous_image:
                record_image_change(
                    employee=self.request.user,
                    item_type="Machine",
                    item_name=item_name,
                    previous_image=previous_image,
                    new_image=None,
                )

            # Record ordinary machine deletion.
            record_activity(
                employee=self.request.user,
                action="Deleted",
                item_type="Machine",
                item_name=item_name,
                previous_values=previous_values,
            )

            instance.delete()


# ==================================================
# PRODUCT / SPARE PART API
# ==================================================

class ProductViewSet(viewsets.ModelViewSet):

    queryset = Product.objects.select_related("machine").all()

    serializer_class = ProductSerializer

    parser_classes = [
        MultiPartParser,
        FormParser,
        JSONParser,
    ]

    def perform_create(self, serializer):
        """
        Create a spare part.

        Spare-part details and image history are
        recorded separately.
        """

        product = serializer.save()

        item_name = f"{product.name} ({product.sku})"

        # Ordinary spare-part creation history.
        record_activity(
            employee=self.request.user,
            action="Created",
            item_type="Product",
            item_name=item_name,
            new_values=product_values(product),
        )

        # Separate image history.
        if product.image:
            record_image_change(
                employee=self.request.user,
                item_type="Product",
                item_name=item_name,
                previous_image=None,
                new_image=product.image.name,
            )

    def perform_update(self, serializer):
        """
        Update spare-part details.

        Separately records:
        - Ordinary spare-part changes
        - Image changes
        - Stock inward/outward changes
        """

        previous_product = serializer.instance

        # Store old spare-part values.
        previous_values = product_values(previous_product)

        previous_quantity = previous_product.quantity

        # Store old image filename.
        previous_image = (
            previous_product.image.name
            if previous_product.image else None
        )

        # Save updated spare part.
        product = serializer.save()

        new_values = product_values(product)

        current_quantity = product.quantity

        # Get new image filename.
        new_image = (
            product.image.name
            if product.image else None
        )

        item_name = f"{product.name} ({product.sku})"

        # NORMAL SPARE-PART UPDATE HISTORY

        # Only record an update if a non-image field changed.
        if previous_values != new_values:
            record_activity(
                employee=self.request.user,
                action="Updated",
                item_type="Product",
                item_name=item_name,
                previous_values=previous_values,
                new_values=new_values,
            )

        # IMAGE CHANGE HISTORY

        record_image_change(
            employee=self.request.user,
            item_type="Product",
            item_name=item_name,
            previous_image=previous_image,
            new_image=new_image,
        )

        # STOCK MOVEMENT HISTORY

        if (
            previous_quantity is not None
            and current_quantity is not None
            and previous_quantity != current_quantity
        ):

            difference = current_quantity - previous_quantity

            if difference > 0:
                action = "Inward"
                movement_quantity = difference

            else:
                action = "Outward"
                movement_quantity = abs(difference)

            record_activity(
                employee=self.request.user,
                action=action,
                item_type="Product",
                item_name=item_name,
                previous_values={
                    "quantity": previous_quantity,
                },
                new_values={
                    "quantity": current_quantity,
                    "transaction_quantity": movement_quantity,
                },
            )

    def destroy(self, request, *args, **kwargs):
        """
        Prevent deleting a spare part with transaction history.
        """

        product = self.get_object()

        if product.transactions.exists():
            return Response(
                {
                    "detail": (
                        "Cannot delete a spare part "
                        "with transaction history."
                    )
                },
                status=status.HTTP_409_CONFLICT,
            )

        return super().destroy(request, *args, **kwargs)

    def perform_destroy(self, instance):
        """
        Record spare-part deletion and image removal separately.
        """

        previous_values = product_values(instance)

        previous_image = (
            instance.image.name
            if instance.image else None
        )

        item_name = f"{instance.name} ({instance.sku})"

        with transaction.atomic():

            # Ordinary spare-part deletion history.
            record_activity(
                employee=self.request.user,
                action="Deleted",
                item_type="Product",
                item_name=item_name,
                previous_values=previous_values,
            )

            # Separate image removal history.
            if previous_image:
                record_image_change(
                    employee=self.request.user,
                    item_type="Product",
                    item_name=item_name,
                    previous_image=previous_image,
                    new_image=None,
                )

            instance.delete()

    def get_queryset(self):
        """
        Support machine filtering and spare-part searching.
        """

        qs = super().get_queryset()

        machine_id = self.request.query_params.get("machine")
        search = self.request.query_params.get("search")

        if machine_id:
            qs = qs.filter(machine_id=machine_id)

        if search:
            qs = qs.filter(
                Q(name__icontains=search) |
                Q(sku__icontains=search) |
                Q(rack_number__icontains=search) |
                Q(shelf_number__icontains=search) |
                Q(bin_location__icontains=search)
            )

        return qs


# ==================================================
# STOCK TRANSACTION API
# ==================================================

class TransactionViewSet(viewsets.ReadOnlyModelViewSet):

    queryset = StockTransaction.objects.select_related(
        "machine",
        "product"
    ).all()

    serializer_class = StockTransactionSerializer


@api_view(["POST"])
def record_transaction(request):
    """
    Record stock inward or outward transactions.

    Updates product quantity and creates transaction
    and activity-history records.
    """

    serializer = StockTransactionSerializer(
        data=request.data
    )

    serializer.is_valid(raise_exception=True)

    data = serializer.validated_data

    product = data["product"]
    kind = data["transaction_type"]
    qty = data["quantity"]

    if qty <= 0:
        raise ValidationError({
            "quantity": "Quantity must be greater than zero."
        })

    if kind not in (
        StockTransaction.INWARD,
        StockTransaction.OUTWARD
    ):
        raise ValidationError({
            "type": "Type must be Inward or Outward."
        })

    with transaction.atomic():

        # Lock the product row while updating its stock.
        product = Product.objects.select_for_update().get(
            pk=product.pk
        )

        if product.quantity is None:
            raise ValidationError({
                "quantity": (
                    "Current stock quantity is unconfirmed. "
                    "Update the product quantity first."
                )
            })

        previous_quantity = product.quantity

        # Check available stock before outward movement.
        if (
            kind == StockTransaction.OUTWARD
            and qty > product.quantity
        ):
            raise ValidationError({
                "quantity": (
                    f"Insufficient stock. "
                    f"Available quantity: {product.quantity}."
                )
            })

        # Update stock quantity.
        if kind == StockTransaction.INWARD:
            product.quantity = F("quantity") + qty

        else:
            product.quantity = F("quantity") - qty

        product.save(
            update_fields=["quantity"]
        )

        product.refresh_from_db()

        # Save stock transaction.
        saved = StockTransaction.objects.create(
            machine=product.machine,
            product=product,
            transaction_type=kind,
            quantity=qty,
        )

        # Save spare-part activity history.
        record_activity(
            employee=request.user,
            action=kind,
            item_type="Product",
            item_name=f"{product.name} ({product.sku})",
            previous_values={
                "quantity": previous_quantity,
            },
            new_values={
                "quantity": product.quantity,
                "transaction_quantity": qty,
            },
        )

    return Response(
        StockTransactionSerializer(saved).data,
        status=status.HTTP_201_CREATED
    )


# ==================================================
# DASHBOARD API
# ==================================================

@api_view(["GET"])
def dashboard(request):
    """
    Return inventory dashboard statistics.
    """

    products = Product.objects.all()

    total_products = products.count()

    available_stock = (
        products.aggregate(
            total=Sum("quantity")
        )["total"] or 0
    )

    low_stock = products.filter(
        quantity__isnull=False,
        quantity__gt=0,
        minimum__isnull=False,
        quantity__lte=F("minimum")
    ).count()

    pending = products.filter(
        quantity__isnull=True
    ).count()

    outward = StockTransaction.objects.filter(
        transaction_type=StockTransaction.OUTWARD
    ).aggregate(
        total=Sum("quantity")
    )["total"] or 0

    inward = StockTransaction.objects.filter(
        transaction_type=StockTransaction.INWARD
    ).aggregate(
        total=Sum("quantity")
    )["total"] or 0

    recent = StockTransaction.objects.select_related(
        "machine",
        "product"
    )[:5]

    return Response({
        "total_machines": Machine.objects.count(),

        "total_products": total_products,

        "available_stock": available_stock,

        "low_stock_count": low_stock,

        "total_inward": inward,

        "total_outward": outward,

        "pending_count": pending,

        "recent_transactions": StockTransactionSerializer(
            recent,
            many=True
        ).data,
    })


# ==================================================
# ACTIVITY HISTORY API
# ==================================================

class ActivityLogViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Return activity history for the admin user.

    The frontend separates:
    - Spare-part inventory activity
    - Machine and spare-part image activity
    """

    queryset = ActivityLog.objects.select_related(
        "employee"
    ).all()

    serializer_class = ActivityLogSerializer

    permission_classes = [IsAdminUser]


# ==================================================
# WEBSITE VISIT SUMMARY AND LOGIN HISTORY API
# ==================================================

@api_view(["GET"])
@permission_classes([IsAdminUser])
def website_visit_summary(request):
    """
    Return website login statistics and individual login events.

    Supports:
    - Today's login summary
    - Historical date search
    - All-time login totals
    - Employee-wise login statistics
    - Individual login history

    Date format:
    YYYY-MM-DD

    Example:
    /api/website-visits/?date=2026-12-25
    """

    # --------------------------------------------------
    # 1. GET SELECTED DATE
    # --------------------------------------------------

    today = timezone.localdate()

    current_timezone = timezone.get_current_timezone()

    requested_date = request.query_params.get("date")

    if requested_date:

        try:
            selected_date = datetime.strptime(
                requested_date,
                "%Y-%m-%d"
            ).date()

        except ValueError:
            return Response(
                {
                    "detail": (
                        "Invalid date. Use YYYY-MM-DD format."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST
            )

    else:
        selected_date = today

    # --------------------------------------------------
    # 2. SELECTED DATE TIME RANGE
    # --------------------------------------------------

    selected_start = timezone.make_aware(
        datetime.combine(
            selected_date,
            time.min
        ),
        current_timezone
    )

    selected_end = timezone.make_aware(
        datetime.combine(
            selected_date + timedelta(days=1),
            time.min
        ),
        current_timezone
    )

    # --------------------------------------------------
    # 3. TODAY'S TIME RANGE
    # --------------------------------------------------

    today_start = timezone.make_aware(
        datetime.combine(
            today,
            time.min
        ),
        current_timezone
    )

    tomorrow_start = timezone.make_aware(
        datetime.combine(
            today + timedelta(days=1),
            time.min
        ),
        current_timezone
    )

    # --------------------------------------------------
    # 4. DATE FILTERS
    # --------------------------------------------------

    selected_date_filter = Q(
        visited_at__gte=selected_start,
        visited_at__lt=selected_end
    )

    today_filter = Q(
        visited_at__gte=today_start,
        visited_at__lt=tomorrow_start
    )

    # --------------------------------------------------
    # 5. EMPLOYEE-WISE LOGIN SUMMARY
    # --------------------------------------------------

    visit_summary = (
        WebsiteVisit.objects
        .values(
            "employee_id",
            "employee__username",
            "employee__first_name",
            "employee__last_name",
        )
        .annotate(

            # All-time successful logins.
            visit_count=Count("id"),

            # Today's successful logins.
            today_visit_count=Count(
                "id",
                filter=today_filter
            ),

            # Selected date's successful logins.
            selected_date_visit_count=Count(
                "id",
                filter=selected_date_filter
            ),

            # Latest login across all dates.
            last_visited=Max("visited_at"),

            # Latest login on the selected date.
            last_visited_on_date=Max(
                "visited_at",
                filter=selected_date_filter
            ),
        )
        .order_by(
            "-selected_date_visit_count",
            "-visit_count"
        )
    )

    employees = []

    for item in visit_summary:

        first_name = item["employee__first_name"] or ""
        last_name = item["employee__last_name"] or ""

        employee_name = (
            f"{first_name} {last_name}"
        ).strip()

        if not employee_name:
            employee_name = item["employee__username"]

        employees.append({

            "employee_id": item["employee_id"],

            "employee_name": employee_name,

            "employee_username": item["employee__username"],

            # All-time count.
            "visit_count": item["visit_count"],

            # Today's count.
            "today_visit_count": item["today_visit_count"],

            # Selected date count.
            "selected_date_visit_count":
                item["selected_date_visit_count"],

            # Latest login across all dates.
            "last_visited": item["last_visited"],

            # Latest login on the selected date.
            "last_visited_on_date":
                item["last_visited_on_date"],
        })

    # --------------------------------------------------
    # 6. INDIVIDUAL LOGIN HISTORY
    # --------------------------------------------------

    # Each WebsiteVisit object represents one successful login.
    # We return one row for each record.

    login_records = (
        WebsiteVisit.objects
        .select_related("employee")
        .filter(selected_date_filter)
        .order_by("-visited_at", "-id")
    )

    login_history = []

    for visit in login_records:

        local_login = timezone.localtime(
            visit.visited_at,
            current_timezone
        )

        login_history.append({

            # Django automatically provides this employee ID.
            "user_id": visit.employee_id,

            # Employee username from the Django user table.
            "username": visit.employee.username,

            # Date displayed in DD/MM/YYYY format.
            "login_date": local_login.strftime("%d/%m/%Y"),

            # Time displayed in 12-hour format.
            "login_time": (
                local_login.strftime("%I:%M:%S %p")
                .lstrip("0")
                .lower()
            ),

            # Original timestamp for reference.
            "visited_at": local_login.isoformat(),
        })

    # --------------------------------------------------
    # 7. SELECTED DATE STATISTICS
    # --------------------------------------------------

    selected_date_total = len(login_history)

    selected_employee_count = (
        WebsiteVisit.objects
        .filter(selected_date_filter)
        .values("employee_id")
        .distinct()
        .count()
    )

    # --------------------------------------------------
    # 8. TODAY'S STATISTICS
    # --------------------------------------------------

    today_total = WebsiteVisit.objects.filter(
        today_filter
    ).count()

    today_employee_count = (
        WebsiteVisit.objects
        .filter(today_filter)
        .values("employee_id")
        .distinct()
        .count()
    )

    # --------------------------------------------------
    # 9. ALL-TIME STATISTICS
    # --------------------------------------------------

    all_time_total = WebsiteVisit.objects.count()

    all_time_employee_count = (
        WebsiteVisit.objects
        .values("employee_id")
        .distinct()
        .count()
    )

    # --------------------------------------------------
    # 10. FINAL API RESPONSE
    # --------------------------------------------------

    return Response({

        # Selected date.
        "selected_date": selected_date.isoformat(),

        # All-time statistics.
        "total_visits": all_time_total,

        "employee_count": all_time_employee_count,

        # Today's statistics.
        "total_visits_today": today_total,

        "employee_count_today": today_employee_count,

        # Selected date statistics.
        "total_visits_on_date": selected_date_total,

        "employee_count_on_date": selected_employee_count,

        # Existing employee-wise summary.
        "employees": employees,

        # NEW: Individual login history for the frontend.
        "login_history": login_history,

    })


# ==================================================
# CUSTOM PACCO LOGIN VIEW
# ==================================================

class PACCOLoginView(LoginView):
    """
    Website login tracking is handled by the
    user_logged_in signal at the top of this file.

    No manual visit insertion is performed here,
    preventing duplicate login records.
    """

    pass
from django.urls import path, include
from rest_framework.routers import DefaultRouter

from .views import (
    MachineViewSet,
    ProductViewSet,
    TransactionViewSet,
    ActivityLogViewSet,
    record_transaction,
    dashboard,
    website_visit_summary,
)


# ==========================================
# API ROUTER
# ==========================================

router = DefaultRouter()

router.register(
    "machines",
    MachineViewSet,
    basename="machine"
)

router.register(
    "products",
    ProductViewSet,
    basename="product"
)

router.register(
    "transactions",
    TransactionViewSet,
    basename="transaction"
)

router.register(
    "activity-history",
    ActivityLogViewSet,
    basename="activity-history"
)


# ==========================================
# API URLS
# ==========================================

urlpatterns = [

    # Stock inward and outward transactions
    path(
        "transactions/record/",
        record_transaction,
        name="record-transaction"
    ),

    # Dashboard information
    path(
        "dashboard/",
        dashboard,
        name="dashboard"
    ),

    # Employee-wise website visit summary
    path(
        "website-visits/",
        website_visit_summary,
        name="website-visit-summary"
    ),

    # Machine, product, transaction and activity APIs
    path(
        "",
        include(router.urls)
    ),

]
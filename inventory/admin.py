
from django.contrib import admin
from .models import Machine, Product, StockTransaction, ActivityLog


@admin.register(Machine)
class MachineAdmin(admin.ModelAdmin):
    list_display = ("name", "code")
    search_fields = ("name", "code")


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = (
        "name", "sku", "machine", "quantity", "minimum", "price"
    )
    list_filter = ("machine",)
    search_fields = ("name", "sku")


@admin.register(StockTransaction)
class StockTransactionAdmin(admin.ModelAdmin):
    list_display = (
        "created_at", "machine", "product",
        "transaction_type", "quantity"
    )
    list_filter = ("transaction_type", "machine")


@admin.register(ActivityLog)
class ActivityLogAdmin(admin.ModelAdmin):

    list_display = (
        "employee",
        "action",
        "item_type",
        "item_name",
        "created_at",
    )

    list_filter = (
        "action",
        "item_type",
        "created_at",
    )

    search_fields = (
        "employee__username",
        "employee__first_name",
        "employee__last_name",
        "item_name",
        "item_type",
    )

    readonly_fields = (
        "employee",
        "action",
        "item_type",
        "item_name",
        "previous_values",
        "new_values",
        "created_at",
    )

    
    list_select_related = ("employee",)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

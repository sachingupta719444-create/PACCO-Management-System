
import os

from django.views.decorators.csrf import ensure_csrf_cookie
from django.contrib import admin
from django.urls import path, include, re_path
from django.views.generic import TemplateView
from django.contrib.auth.decorators import login_required
from django.views.static import serve

from django.contrib.auth.views import (
    LogoutView,
    PasswordResetView,
    PasswordResetDoneView,
    PasswordResetConfirmView,
    PasswordResetCompleteView,
)

from django.conf import settings

# Custom login view for recording website visits
from inventory.views import PACCOLoginView


# ==========================================
# PACCO URL CONFIGURATION
# ==========================================

urlpatterns = [

    # ==========================================
    # LOGIN AND LOGOUT
    # ==========================================

    path(
        "login/",
        PACCOLoginView.as_view(
            template_name="registration/login.html"
        ),
        name="login",
    ),

    path(
        "logout/",
        LogoutView.as_view(
            next_page="/login/"
        ),
        name="logout",
    ),

    # ==========================================
    # PASSWORD RESET
    # ==========================================

    path(
        "password-reset/",
        PasswordResetView.as_view(
            template_name="registration/password_reset_form.html",
            email_template_name="registration/password_reset_email.txt",
            html_email_template_name="registration/password_reset_email.html",
            subject_template_name="registration/password_reset_subject.txt",
        ),
        name="password_reset",
    ),

    path(
        "password-reset/done/",
        PasswordResetDoneView.as_view(
            template_name="registration/password_reset_done.html",
        ),
        name="password_reset_done",
    ),

    path(
        "password-reset/<uidb64>/<token>/",
        PasswordResetConfirmView.as_view(
            template_name="registration/password_reset_confirm.html",
        ),
        name="password_reset_confirm",
    ),

    path(
        "password-reset/complete/",
        PasswordResetCompleteView.as_view(
            template_name="registration/password_reset_complete.html",
        ),
        name="password_reset_complete",
    ),

    # ==========================================
    # MAIN INVENTORY WEBSITE
    # ==========================================

    path(
        "",
        login_required(
            ensure_csrf_cookie(
                TemplateView.as_view(
                    template_name="inventory/index.html"
                )
            )
        ),
        name="inventory-home",
    ),

    # ==========================================
    # ADMIN AND INVENTORY API
    # ==========================================

    path("admin/", admin.site.urls),

    path("api/", include("inventory.urls")),

]


# ==========================================
# MEDIA FILE CONFIGURATION
# ==========================================

# Temporary media serving for Cloudflare testing.

SERVE_MEDIA = (
    settings.DEBUG
    or os.environ.get("DJANGO_SERVE_MEDIA", "0") == "1"
)

if SERVE_MEDIA:
    urlpatterns += [
        re_path(
            r"^media/(?P<path>.*)$",
            serve,
            {
                "document_root": settings.MEDIA_ROOT,
            },
        ),
    ]

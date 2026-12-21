#!/usr/bin/env python3
"""Applies the Helixona look to the sign-in page of one app of the shared login.

    python3 scripts/login-branding.py <user pool id> <app client id> [region]

Uses the newer Cognito "managed login" pages (the pool's domain must be on version 2).
Needs botocore (installed together with the AWS CLI from pip, or `pip install botocore`).
"""
import pathlib
import sys

import botocore.session
from botocore.exceptions import ClientError

if len(sys.argv) < 3:
    sys.exit(__doc__)
pool_id, client_id = sys.argv[1], sys.argv[2]
region = sys.argv[3] if len(sys.argv) > 3 else "us-east-1"
cognito = botocore.session.get_session().create_client("cognito-idp", region_name=region)
ASSETS = pathlib.Path(__file__).resolve().parent.parent / "assets"

# Same palette as platforms.helixona.com
INK, CARD, FIELD, LINE = "050505ff", "0d0c0bff", "161412ff", "3a352dff"
TEXT, MUTED, GOLD, GOLD_HI, ON_GOLD = "f3efe7ff", "a39b8fff", "d4b77aff", "e6cf99ff", "0b0a09ff"


def both(value):
    """Look the same whatever theme the person's device uses."""
    return {"lightMode": value, "darkMode": value}


def button(bg, hi, fg, border=None):
    def state(color):
        s = {"backgroundColor": color, "textColor": fg}
        if border:
            s["borderColor"] = border
        return s
    return both({"defaults": state(bg), "hover": state(hi), "active": state(hi)})


settings = {
    "categories": {
        # "LIGHT" on purpose: the Helixona colours are given for both modes, but Cognito only
        # applies them fully in light mode; in DARK its own navy theme overrides page and links.
        "global": {"colorSchemeMode": "LIGHT", "pageHeader": {"enabled": False},
                   "pageFooter": {"enabled": False}, "spacingDensity": "REGULAR"},
        "form": {"displayGraphics": False, "instructions": {"enabled": False},
                 "languageSelector": {"enabled": False}, "sessionTimerDisplay": "NONE",
                 "location": {"horizontal": "CENTER", "vertical": "CENTER"}},
    },
    "components": {
        "pageBackground": {"image": {"enabled": False}, "lightMode": {"color": INK}, "darkMode": {"color": INK}},
        "pageText": both({"headingColor": TEXT, "bodyColor": MUTED, "descriptionColor": MUTED}),
        "form": {"borderRadius": 14, "backgroundImage": {"enabled": False},
                 "logo": {"enabled": True, "formInclusion": "IN", "location": "CENTER", "position": "TOP"},
                 **both({"backgroundColor": CARD, "borderColor": LINE})},
        "primaryButton": button(GOLD, GOLD_HI, ON_GOLD),
        "secondaryButton": button(CARD, FIELD, GOLD, GOLD),
        "alert": {"borderRadius": 8, **both({"error": {"backgroundColor": "2a1210ff", "borderColor": "e08a82ff"}})},
    },
    "componentClasses": {
        "buttons": {"borderRadius": 8},
        "input": {"borderRadius": 8, **both({"defaults": {"backgroundColor": FIELD, "borderColor": LINE},
                                             "placeholderColor": "6d665dff"})},
        "inputLabel": both({"textColor": TEXT}),
        "inputDescription": both({"textColor": MUTED}),
        "link": both({"defaults": {"textColor": GOLD}, "hover": {"textColor": GOLD_HI}}),
        "focusState": both({"borderColor": GOLD}),
        "divider": both({"borderColor": LINE}),
        "optionControls": both({"defaults": {"backgroundColor": FIELD, "borderColor": LINE},
                                "selected": {"backgroundColor": GOLD, "foregroundColor": ON_GOLD}}),
    },
}

assets = [
    {"Category": category, "ColorMode": mode, "Extension": ext, "Bytes": (ASSETS / name).read_bytes()}
    for mode in ("LIGHT", "DARK")
    for category, ext, name in (("FORM_LOGO", "PNG", "login-logo-form.png"), ("FAVICON_SVG", "SVG", "login-favicon.svg"))
]

try:
    existing = cognito.describe_managed_login_branding_by_client(UserPoolId=pool_id, ClientId=client_id)
    cognito.update_managed_login_branding(
        UserPoolId=pool_id, ManagedLoginBrandingId=existing["ManagedLoginBranding"]["ManagedLoginBrandingId"],
        UseCognitoProvidedValues=False, Settings=settings, Assets=assets)
except ClientError as err:
    if err.response["Error"]["Code"] != "ResourceNotFoundException":
        raise
    cognito.create_managed_login_branding(
        UserPoolId=pool_id, ClientId=client_id, UseCognitoProvidedValues=False, Settings=settings, Assets=assets)
print(f"Helixona sign-in style applied to app client {client_id}")

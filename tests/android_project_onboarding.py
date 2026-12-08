"""Run the owner and invitee project-selection paths on the dedicated QA AVD."""
import secrets
import uuid

from android_field import ensure_test_sign_in, enter, find, request, tap


def account():
    suffix = uuid.uuid4().hex[:12]
    email = "manager" + suffix + "@example.test"
    password = secrets.token_hex(12)
    _, token = request("/api/auth/sign-up/email", {
        "name": "Project onboarding QA", "email": email, "password": password,
    })
    return email, password, token


def project(token, name):
    company, _ = request("/v1/companies", {"name": name}, token)
    created, _ = request("/v1/companies/" + company["id"] + "/projects",
                         {"name": "Field project"}, token)
    return created["id"]


def run():
    ensure_test_sign_in()
    email, password, owner = account()
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    find("Refresh projects")
    find("Invitation code", editable=True)
    project(owner, "Owner onboarding")
    tap("Refresh projects")
    tap("Owner onboarding / Field project")
    find("Assigned work")

    _, _, manager = account()
    invited_project = project(manager, "Invited onboarding")
    invite, _ = request("/v1/projects/" + invited_project + "/invitations",
                        {"email": email}, manager)
    tap("Account")
    enter("Invitation code", invite["code"])
    tap("Join project", allow_scroll=True)
    tap("Invited onboarding / Field project")
    find("Assigned work")
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Field sign in")
    print("PASS Android project discovery, invitation redemption and sign-out")


if __name__ == "__main__":
    run()

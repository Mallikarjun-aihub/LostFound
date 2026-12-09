"""Sending email. In development emails are printed in the terminal."""
import smtplib
from email.message import EmailMessage

from app.config import settings


def send_email(to: str, subject: str, body: str) -> None:
    if settings.email_backend == "smtp":
        try:
            msg = EmailMessage()
            msg["From"] = settings.email_from
            msg["To"] = to
            msg["Subject"] = subject
            msg.set_content(body)
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as server:
                server.starttls()
                if settings.smtp_user:
                    server.login(settings.smtp_user, settings.smtp_password)
                server.send_message(msg)
        except Exception as exc:  # background task: log, never crash the request
            print(f"[email] FAILED to send to {to}: {exc!r}", flush=True)
        return

    print(f"\n===== EMAIL (console) =====\nTo: {to}\nSubject: {subject}\n\n{body}\n===========================\n", flush=True)


def send_verification_email(to: str, name: str, token: str) -> None:
    link = f"{settings.frontend_url}/verify-email?token={token}"
    send_email(
        to,
        "Verify your email",
        f"Hi {name},\n\nConfirm your email to start posting reports:\n{link}\n\n"
        f"The link works for {settings.verify_email_hours} hours. "
        "If you did not create an account, ignore this email.",
    )


def send_password_reset_email(to: str, name: str, token: str) -> None:
    link = f"{settings.frontend_url}/reset-password?token={token}"
    send_email(
        to,
        "Reset your password",
        f"Hi {name},\n\nReset your password here:\n{link}\n\n"
        f"The link works for {settings.reset_password_minutes} minutes. "
        "If you did not ask for this, ignore this email; your password is unchanged.",
    )


def send_account_exists_email(to: str, name: str) -> None:
    link = f"{settings.frontend_url}/forgot-password"
    send_email(
        to,
        "You already have an account",
        f"Hi {name},\n\nSomeone tried to register with this email, but you already have an account.\n"
        f"If it was you, sign in, or reset your password here: {link}\n"
        "If it was not you, you can ignore this email.",
    )

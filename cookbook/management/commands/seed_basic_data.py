import os
import secrets

from django.contrib.auth.models import User
from django.core.management.base import BaseCommand
from django_scopes import scopes_disabled

from cookbook.models import Space


class Command(BaseCommand):
    help = 'Seeds some basic data (space, account, food). The password of the account is SEED_PASSWORD, or a random one that is shown.'

    def handle(self, *args, **options):
        password = (os.getenv('SEED_PASSWORD') or '').strip()
        generated = not password
        if generated:
            password = secrets.token_urlsafe(16)

        with scopes_disabled():
            user = User.objects.get_or_create(username='test')[0]
            user.set_password(password)
            user.save()

            Space.objects.get_or_create(
                name='Test Space',
                created_by=user
            )

        if generated:
            self.stdout.write(f'Account test, password: {password}')

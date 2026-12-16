"""Check ERP configuration offline. Never load shell code or print values."""
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
import os
import re
import sys
import stat


def read_private(path):
    try:
        mode = path.lstat()
        if not stat.S_ISREG(mode.st_mode) or mode.st_mode & 0o077 or mode.st_uid != os.geteuid():
            return {}, ['owner/mode']
        data = {}
        for line in path.read_text().splitlines():
            if not line.strip() or line.lstrip().startswith('#'):
                continue
            name, eq, value = line.partition('=')
            if not eq or not name.isidentifier() or name in data:
                return {}, ['format']
            data[name] = value.strip().strip('"').strip("'")
        return data, []
    except (OSError, UnicodeError):
        return {}, ['unavailable']


def check(root):
    failed = False
    hosts = set()
    for role in ['runtime', 'migrate']:
        name = role + '.env'
        env, errors = read_private(root / name)
        if not errors:
            try:
                url = urlsplit(env.get('DATABASE_URL', ''))
                if not (url.scheme in ('postgres', 'postgresql') and url.username == 'mb_erp_' + role
                        and url.password and (url.hostname or '').endswith('.ap-northeast-2.rds.amazonaws.com')
                        and url.port in (None, 5432) and url.path == '/mb_erp'
                        and parse_qs(url.query, keep_blank_values=True) == {'sslmode':['verify-full']}):
                    errors.append('DATABASE_URL')
                hosts.add(url.hostname)
            except ValueError:
                errors.append('DATABASE_URL')
            if env.get('NODE_EXTRA_CA_CERTS') != '/run/erp-control/rds-ca.pem':
                errors.append('NODE_EXTRA_CA_CERTS')
            if role == 'runtime':
                email = bool(env.get('SMTP_URL') and env.get('MAIL_FROM'))
                google = bool(env.get('GOOGLE_CLIENT_ID') and env.get('GOOGLE_CLIENT_SECRET'))
                if not (email or google):
                    errors.append('login method required')
                for first, second in [('SMTP_URL', 'MAIL_FROM'), ('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET')]:
                    if bool(env.get(first)) != bool(env.get(second)):
                        errors.append(first + '/' + second)
                if email and not re.match(r'^smtps?://[^/\s]+', env['SMTP_URL'], re.I):
                    errors.append('SMTP_URL')
                bot = env.get('SLACK_BOT_TOKEN')
                hook = env.get('SLACK_WEBHOOK_URL')
                if env.get('SLACK_SIGNING_SECRET') and not bot:
                    errors.append('SLACK_BOT_TOKEN')
                if (env.get('SLACK_WEBHOOK_DOC') or env.get('SLACK_WEBHOOK_MONEY')) and not hook:
                    errors.append('SLACK_WEBHOOK_URL')
                schedule = env.get('SLACK_SCHEDULE_ENABLED', '')
                if schedule not in ('true', 'false', '') or (schedule == 'true' and not (bot or hook)):
                    errors.append('SLACK_SCHEDULE_ENABLED')
                tokens = set()
                if env.get('MCP_TOKENS'):
                    for pair in env['MCP_TOKENS'].split(','):
                        match = re.fullmatch(r'([^\s,=]+)=([^\s,=@]+@[^\s,=@]+)', pair.strip())
                        if not match or match[1] in tokens:
                            errors.append('MCP_TOKENS')
                            break
                        tokens.add(match[1])
                for key in ['AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','EVIDENCE_BUCKET']:
                    if not env.get(key):
                        errors.append(key)
                if len(env.get('AUTH_SECRET','')) < 32:
                    errors.append('AUTH_SECRET')
                for key in ['APP_ORIGIN','APP_BASE_URL']:
                    if env.get(key) != 'https://erp.mightyblessing.com':
                        errors.append(key)
                if env.get('AWS_REGION') != 'ap-northeast-2' or env.get('S3_ENDPOINT') or not env.get('EVIDENCE_BUCKET','').startswith('mb-erp-evidence-'):
                    errors.append('S3 region/endpoint')
            elif set(env) - {'DATABASE_URL','NODE_EXTRA_CA_CERTS'}:
                errors.append('unexpected settings')
        print(name, ' '.join(errors) if errors else 'OK')
        failed |= bool(errors)
    if len(hosts) > 1:
        print('RDS host mismatch')
        failed = True
    if not (root/'control/rds-ca.pem').is_file():
        print('missing CA')
        failed = True
    return int(failed)


if __name__ == '__main__':
    sys.exit(check(Path(sys.argv[1] if len(sys.argv) > 1 else '/etc/mb-erp')))

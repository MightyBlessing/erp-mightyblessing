"""Check ERP configuration offline. Never load shell code or print values."""
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
import os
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
                for key in ['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','SMTP_URL','MAIL_FROM',
                            'SLACK_BOT_TOKEN','SLACK_SIGNING_SECRET','SLACK_WEBHOOK_URL','MCP_TOKENS',
                            'AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','EVIDENCE_BUCKET']:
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

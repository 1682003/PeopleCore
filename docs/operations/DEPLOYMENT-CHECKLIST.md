# PeopleCore Deployment Checklist

## Before deployment

- [ ] Set NODE_ENV=production.
- [ ] Use unique, strong JWT access and refresh secrets.
- [ ] Do not commit .env files.
- [ ] Use a private PostgreSQL network.
- [ ] Restrict Redis to internal services.
- [ ] Configure HTTPS at the reverse proxy/load balancer.
- [ ] Configure CORS for the real frontend origin.
- [ ] Configure backups and test restoration.
- [ ] Configure monitoring and alerting.
- [ ] Review all migrations before release.
- [ ] Run API, payroll, analytics, and frontend tests.
- [ ] Verify employee and salary authorization.
- [ ] Verify payslip access restrictions.
- [ ] Verify log retention and access policies.

## Important limitations

A successful Docker build does not prove production readiness.
A successful database backup does not prove recoverability.
HTTPS must be configured at the deployment ingress or reverse proxy.
The application must be tested with production-like configuration before release.

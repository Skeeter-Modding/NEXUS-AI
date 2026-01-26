# Nexus AI Platform

Enterprise-grade AI Platform - All-in-one AI solution for businesses.

## Features

- **Multi-Tenant Architecture** - Support multiple organizations with isolated data
- **Multiple AI Providers** - OpenAI, Anthropic Claude, with automatic failover
- **Usage-Based Billing** - Stripe integration with tiered pricing
- **Enterprise Security** - JWT auth, API keys, rate limiting, content moderation
- **Admin Dashboard** - Full-featured React dashboard for management
- **Webhooks** - Real-time event notifications
- **Audit Logging** - Complete audit trail for compliance

## Quick Start

### Prerequisites

- Node.js 18+
- PostgreSQL 14+
- Redis 7+
- Docker (optional)

### Installation

1. **Clone and install dependencies**

```bash
git clone <repository-url>
cd nexus-ai-platform
npm install
```

2. **Configure environment**

```bash
cp .env.example .env
# Edit .env with your configuration
```

3. **Set up the database**

```bash
npx prisma migrate dev
npx prisma generate
```

4. **Start the server**

```bash
# Development
npm run dev

# Production
npm run build
npm start
```

### Docker Deployment

```bash
# Build and start all services
docker-compose up -d

# View logs
docker-compose logs -f api

# Stop services
docker-compose down
```

## Configuration

### Required Environment Variables

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Redis connection string |
| `JWT_SECRET` | Secret for JWT signing (min 32 chars) |
| `JWT_REFRESH_SECRET` | Secret for refresh tokens (min 32 chars) |
| `ENCRYPTION_KEY` | AES encryption key (32 chars) |
| `ENCRYPTION_IV` | AES IV (16 chars) |

### AI Providers

| Variable | Description |
|----------|-------------|
| `OPENAI_API_KEY` | OpenAI API key |
| `ANTHROPIC_API_KEY` | Anthropic API key |

### Stripe Billing (Optional)

| Variable | Description |
|----------|-------------|
| `STRIPE_SECRET_KEY` | Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook secret |

## API Reference

### Authentication

```bash
# Register
POST /api/v1/auth/register
{
  "email": "user@example.com",
  "password": "securepassword",
  "organizationName": "My Company"
}

# Login
POST /api/v1/auth/login
{
  "email": "user@example.com",
  "password": "securepassword"
}
```

### AI Chat

```bash
# Create chat completion
POST /api/v1/ai/chat
Authorization: Bearer <token>
{
  "messages": [
    {"role": "user", "content": "Hello!"}
  ],
  "model": "gpt-4-turbo-preview",
  "temperature": 0.7
}
```

### API Keys

```bash
# Create API key
POST /api/v1/api-keys
Authorization: Bearer <token>
{
  "name": "Production API Key"
}

# Use API key
GET /api/v1/ai/models
X-API-Key: nxai_xxxxxxxxxxxxx
```

## Security Features

### Authentication
- JWT-based authentication with refresh tokens
- Password hashing with bcrypt (configurable rounds)
- Account lockout after failed attempts
- Session management

### Authorization
- Role-based access control (Owner, Admin, Member, Viewer)
- Permission-based API key scopes
- Organization-level data isolation

### Input Validation
- Request validation with Zod schemas
- XSS sanitization
- SQL injection prevention
- Path traversal protection

### Rate Limiting
- Configurable per-tier limits
- Redis-backed distributed rate limiting
- IP and API key based tracking

### Content Moderation
- Input content filtering
- PII detection and masking
- Output safety checks

### Audit Logging
- Complete audit trail
- Security event logging
- Compliance reporting

## Pricing Tiers

| Plan | Price | API Calls | Tokens | Users |
|------|-------|-----------|--------|-------|
| Free | $0/mo | 1,000 | 50K | 2 |
| Starter | $29/mo | 10,000 | 500K | 5 |
| Professional | $99/mo | 100,000 | 5M | 20 |
| Enterprise | $499/mo | Unlimited | Unlimited | Unlimited |

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        Load Balancer                         │
└─────────────────────────────────────────────────────────────┘
                              │
┌─────────────────────────────────────────────────────────────┐
│                      Nexus AI API                            │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐         │
│  │   Auth      │  │   AI        │  │   Billing   │         │
│  │   Service   │  │   Service   │  │   Service   │         │
│  └─────────────┘  └─────────────┘  └─────────────┘         │
└─────────────────────────────────────────────────────────────┘
        │                    │                    │
┌───────┴───────┐    ┌───────┴───────┐    ┌──────┴──────┐
│  PostgreSQL   │    │    Redis      │    │   Stripe    │
│   Database    │    │    Cache      │    │   Webhooks  │
└───────────────┘    └───────────────┘    └─────────────┘
```

## Development

### Running Tests

```bash
npm test
npm run test:coverage
```

### Code Quality

```bash
npm run lint
```

### Database Migrations

```bash
# Create migration
npx prisma migrate dev --name <migration-name>

# Apply migrations
npx prisma migrate deploy

# Reset database
npx prisma migrate reset
```

## Support

For issues and feature requests, please open a GitHub issue.

## License

MIT License - See LICENSE file for details.

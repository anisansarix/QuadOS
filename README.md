# QuadOS

**QuadOS** is an India-first, production-grade modular ERP web application built as a single modular monolith codebase supporting both **cloud-hosted multi-tenant SaaS** and **lightweight self-hosted Docker** deployments.

**Initial MVP Target Segments:**
- Indian B2B Trading & Wholesale/Distribution
- Indian B2B Services & Agencies

## Current Status

- **Current Phase:** Phase 0.2 — Repository, Cross-Platform Config, Antigravity Instructions, and Docs Skeleton
- **Next Phase:** Phase 1 — Product & Architecture Blueprint
- **Application Code:** Not scaffolded yet (pending Phase 1 approval)

## Repository Structure

```text
QuadOS/
├── AGENTS.md                         # Always-on project rules and safety guardrails
├── .agents/
│   ├── rules/
│   │   └── quados-engineering.md     # Model-decision engineering & verification rule
│   └── skills/
│       └── adr-writer/
│           └── SKILL.md              # Progressive-disclosure skill for writing ADRs
├── docs/
│   ├── PRD.md                        # Product Requirements Document (pending Phase 1)
│   ├── ARCHITECTURE.md               # System & module architecture (pending Phase 1)
│   ├── DATABASE.md                   # Schema, tenancy & accounting model (pending Phase 1)
│   ├── SECURITY.md                   # Auth, RBAC, tenant isolation & compliance (pending Phase 1)
│   ├── DEVELOPMENT_WORKFLOW.md       # Local setup, branching, testing & PR workflow
│   ├── DEPLOYMENT.md                 # Cloud SaaS & self-hosted Docker deployment docs
│   ├── decisions/
│   │   └── 000-template.md           # Architecture Decision Record (ADR) template
│   └── roadmap/
│       └── README.md                 # Phased delivery roadmap
├── .gitattributes                    # LF line-ending policy for Docker/Linux parity
├── .gitignore                        # Node, Next.js, Drizzle, testing, Docker & secret ignores
└── README.md                         # This file
```

## Documentation Index

Start with [AGENTS.md](AGENTS.md) for engineering guardrails and [docs/roadmap/README.md](docs/roadmap/README.md) for phase tracking.

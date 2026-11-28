# Documentation index

Where to start, and what every file in `docs/` is for. The [main README](../README.md) is the short version of the
whole project.

## Start here

| Read | For |
|---|---|
| [Setup guide](setup.md) | Installing JDK 25, Maven and (optionally) PostgreSQL 18, and starting the lab |
| [Lab runbook](runbooks/lab.md) | Every lab option (`--db`, `--simple`, users, ports) and what each page does |
| [Identity provider down](runbooks/idp-down.md) | The SOC runbook for when sign-in cannot reach the identity provider |
| [Security architecture](security-architecture.md) | How the pieces fit and why each design choice was made |
| [Threat model](threat-model.md) | STRIDE threats, the control for each, and the test that proves it |
| [Presentation](presentation/) | The project presentation deck (13 November 2026) |

## Demos

| File | What it shows |
|---|---|
| [demo-runbook.md](demo-runbook.md) | The SOC story: a stolen password (A1) and a stolen laptop (A6), about 10 minutes |
| [demo-walkthrough.md](demo-walkthrough.md) | The identity-and-access story: joiners, leavers, approvals, elevation |
| [layer-6/guide/](layer-6/guide/) | One page per lab scenario (A1 to A10, two look-alikes, a quiet day) |

## Reports, layer by layer

Each layer has a build plan (written before) and a report (written after, with the test results).

| Layer | Plan | Report | Parts |
|---|---|---|---|
| 1 Decision engine | | [layer-1-report.md](layer-1-report.md) | |
| 2 Risk detectors | | [layer-2-report.md](layer-2-report.md) | |
| 1 and 2 together | | [report-layers-1-2.md](report-layers-1-2.md) (the maths in full) | |
| 3 Sessions and privileged access | | [layer-3-report.md](layer-3-report.md) | |
| 4 Enforcement points (SASE edge) | [plan](layer-4-plan.md) | [layer-4-report.md](layer-4-report.md) | [layer-4/](layer-4/) |
| 5 SOC loop | [plan](layer-5-plan.md) | [layer-5-report.md](layer-5-report.md) | [layer-5/](layer-5/) |
| 5.2 SOC platform | [plan](layer-5-2-plan.md) | [layer-5-2-report.md](layer-5-2-report.md) | [layer-5-2/](layer-5-2/) |
| 6 Console and lab | [plan](layer-6-plan.md) | [layer-6-report.md](layer-6-report.md) | [layer-6/](layer-6/) ([standards](layer-6/standards.md)) |

## Identity and access (the console's directory database)

| File | What it covers |
|---|---|
| [iam-architecture.md](iam-architecture.md) | How the directory, access requests, elevation and the vault are built |
| [requirements-coverage.md](requirements-coverage.md) | Each requirement and the test that covers it |
| [iam-stage-links.md](iam-stage-links.md) | How the build stages depend on each other |
| [dependencies.md](dependencies.md) | The only two runtime libraries, and why |

## The DBMS project (identity and access governance)

The separate PostgreSQL database in [`db/iga/`](../db/iga). Its documents are in [`dbms/`](dbms/):
[build-report.md](dbms/build-report.md), the [ER diagram](dbms/iga_er.md), and the saved outputs of the demos
(atomicity, isolation, deadlock, durability, backup and restore, query plans) and the SQL test runs.

## Project history (dated)

These record the project at the date they were written; their numbers (tests, lines) are from that date.
The current numbers are in the [main README](../README.md).

| File | What it is |
|---|---|
| [project-state.md](project-state.md) | Full state and progress log for Layers 1 to 5 |
| [project-overview.md](project-overview.md) | Whole-project notes, 10 November 2026 |
| [scale-up-proposal.md](scale-up-proposal.md), [scale-up-report.md](scale-up-report.md) | A researched improvement round after the first lab |
| [team-guide.md](team-guide.md) | The guide written for the presentation team, 7 November 2026 |

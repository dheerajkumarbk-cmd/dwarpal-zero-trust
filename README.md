# Dwarpal

*Never trust. Always verify. Explain every decision.*

Dwarpal (द्वारपाल, "gatekeeper") is a **Zero Trust access gate and security operations console**, built as a solo
college project in Java 25 and PostgreSQL. It decides who may get in, explains why, and records every decision in a
trail nobody can quietly change.

**The one idea:** Dwarpal won't let anyone in unless it can prove, in a record nobody can quietly edit, why it let
them in. If the record cannot be written, the action does not happen.

## What it does, in plain words

1. **The gate.** Every login goes through seven checks. Dwarpal works out the chance that the login is an attack
   (Bayes' rule over clues such as a new country, an unknown computer or a network on a threat list) and picks the
   cheapest safe answer: let in, ask for a second factor, or refuse. A tie always goes to refuse.
2. **The security operations centre (SOC).** What happens after a login is watched too. Signed sensor events from
   laptops, firewall and cloud logs go through detection rules; alerts are ranked and grouped into cases. Only alerts
   resting on signed evidence can trigger an action, and only after an analyst signs a decision. A protected person or
   device needs two analysts.
3. **The audit trail.** Every decision and action is written to a keyed hash chain, saved encrypted (AES-256-GCM) and
   checked at every start. Change or delete one record and the chain breaks.
4. **The lab.** A made-up company of 20 people and a browser console. You can start an attack and watch Dwarpal
   handle it: a stolen password tried from abroad (blocked at the door), a stolen laptop (caught by its own signed
   sensor, then isolated), and malware calling home (seen by two sources together).

## Try it

Needs **JDK 25** and Maven 3.9. PostgreSQL 18 is optional (start with `--db off` without it).

```bat
bin\lab.cmd --db off
```

Open **https://localhost:8443/** (trust `lab/pki/ca.pem` in your browser first). The start-up window lists the demo
users and their passwords; they are made up and created on your machine, never stored in the repository.

* Sign in as **ben** (analyst), open **Scenario lab**, start **Stolen laptop**, then press **Confirm attack and
  respond** when the critical alert appears.
* Sign in as **cleo** (SOC lead) for **Overview** and **Monitoring**, as **dana** (administrator) for
  **Administration**, as **hana** (HR) for **Access**.

The lab uses a **simple sign-in** by default: a password only, and a device passkey (Windows Hello) only for people
who register one. `--simple off` asks for a password and a security-key PIN everywhere. More in the
[lab runbook](docs/runbooks/lab.md) and the [setup guide](docs/setup.md).

## Where things are

| Part | Code |
|---|---|
| The gate's seven checks | [`engine/PolicyEngine.java`](src/main/java/dev/dwarpal/engine/PolicyEngine.java) |
| Risk as a probability, cost-optimal action | [`engine/RiskStage.java`](src/main/java/dev/dwarpal/engine/RiskStage.java), [`risk/BayesianRiskAggregator.java`](src/main/java/dev/dwarpal/risk/BayesianRiskAggregator.java), [`decision/CostModel.java`](src/main/java/dev/dwarpal/decision/CostModel.java) |
| Detection rules | [`default-rules.yaml`](src/main/resources/dev/dwarpal/siem/platform/default-rules.yaml), [`siem/platform/CorrelationEngine.java`](src/main/java/dev/dwarpal/siem/platform/CorrelationEngine.java) |
| Signed decisions and playbooks | [`socapi/SocApiServer.java`](src/main/java/dev/dwarpal/socapi/SocApiServer.java), [`response/Playbooks.java`](src/main/java/dev/dwarpal/response/Playbooks.java) |
| Audit trail | [`audit/AuditLog.java`](src/main/java/dev/dwarpal/audit/AuditLog.java), [`console/ConsoleTrail.java`](src/main/java/dev/dwarpal/console/ConsoleTrail.java) |
| Console (server and pages) | [`console/`](src/main/java/dev/dwarpal/console), [`resources/console/`](src/main/resources/console) |
| Lab and attack scenarios | [`lab/`](src/main/java/dev/dwarpal/lab), [`lab/scenarios/ScenarioCatalog.java`](src/main/java/dev/dwarpal/lab/scenarios/ScenarioCatalog.java) |
| Console's directory database | [`directory/`](src/main/java/dev/dwarpal/directory), [`db/migrations/`](src/main/resources/db/migrations) |
| DBMS course project | [`db/iga/`](db/iga) and [`docs/dbms/`](docs/dbms) (see below) |
| All documents | [`docs/README.md`](docs/README.md) (an index of every report and guide) |
| Presentation | [`docs/presentation/`](docs/presentation) (the slide deck) |

## The DBMS project: identity and access governance

A separate PostgreSQL 18 database (`dwarpal_dbms`, schema `iga`) that keeps track of who works in the company, which
systems they can use and why, and makes the common mistakes hard at the database level:

* 18 tables, with security events partitioned by month;
* CHECK and UNIQUE rules, and joiner / mover / leaver procedures that change access in one safe step;
* an append-only audit log, hash-chained, with `verify_audit_chain()`;
* reporting views (separation-of-duties violations, leavers who still have access, dormant and orphan accounts);
* database roles and row-level security;
* demos of atomicity, isolation, deadlock, durability and backup / restore, and 19 SQL tests (all passing).

Start with [`db/iga/README.md`](db/iga/README.md), the [ER diagram](docs/dbms/iga_er.md) and the
[build report](docs/dbms/build-report.md). It is not connected to the console, which has its own smaller directory
database; the DBMS project is the full governance design, shown in PostgreSQL directly.

## Numbers

About 53,000 lines of Java in 364 source files, 1,565 automated tests (85 of them need PostgreSQL), line coverage
held at 80% or more by the build, and no SpotBugs / FindSecBugs findings. Crypto is JDK-only; the only runtime
libraries are SnakeYAML and the PostgreSQL driver.

## Honest notes

* This is a college project and a learning tool, not a product. It runs on one machine, on a simulated company.
* It was designed by me and built with an AI coding assistant (Claude Code). I can explain how every part works.
* The lab's simple sign-in is weaker than the full mode, on purpose, to keep the demo easy; the
  [threat model](docs/threat-model.md) says so (row P6d).

## How it works (technical)

The sections below are the engineering detail, layer by layer.

### Decision pipeline

```
request -> [1] Evidence verification   signed posture / signed login checked against the KeyRing
           [2] Hard gates              freshness, honeytokens, deny-lists: instant DENY
           [3] Attribute resolution    roles, classification, "managed" from the directory
           [4] Risk                    10 Layer-2 scorers -> Bayes with base rate (M3)
           [5] Policy                  YAML grants vs constraints; read-only survives constraints
           [6] Step-up resolution      fresh, device-bound MFA as evidence (per-method beta)
           [7] Obligations             a read-only session may only READ
        -> Decision (+ explanation) -> audit (HMAC chain) -> learning (only from full ALLOWs)
any error at any stage -> DENY
```

The outcome only ever gets stricter along the pipeline (the one exception: a STEP_UP already
satisfied by verified, fresh, device-bound MFA); any internal error denies.

Before risk scoring, the request is made trustworthy: attributes come from the directory, device
posture and login claims count only when signed (Ed25519) by keys in the `KeyRing`. Every decision
is written to an HMAC-chained audit trail ("no audit, no access"), and policy changes need two
administrators' signatures (`PolicyInstaller`). See [docs/security-architecture.md](docs/security-architecture.md).

### Sessions and privileged access (Layer 3)

The **Policy Administrator** (`session.PolicyAdministrator`) turns an allowed login into a session:
a 256-bit token stored only as a hash, bound to a key the client holds. Every request on the session
is signed with that key, used once, and decided again by the engine (continuous evaluation).
Sessions end on idle (30 min), at 10 h, or by revocation, and need fresh, key-bound MFA again after
8 h / 4 h / 1 h / 15 min depending on the data's classification.

**Privileged access** (`pam.PrivilegedAccessManager`): nobody holds admin rights permanently. An
eligible person asks for a role for at most 1 h with WebAuthn and a reason; a different person
approves by signing exactly that request. Break-glass accounts open a sealed credential for 30 min,
page the SOC at once and must be reviewed. See the [Layer 3 report](docs/layer-3-report.md).

### Enforcement points and the SASE edge (Layer 4)

The decision point is useless until something enforces it. Layer 4 puts three enforcement points
(PEPs) in front of real traffic, all reaching the engine only through one **engine API**:

```
 client agent --HTTPS--> ZTNA gateway ----+
 browser -----proxy----> web gateway -----+--mutual TLS 1.3--> engine API --> PA / PAM / engine
 SaaS upload ----------> data guard ------+       (each PEP: own certificate, own resource scope)
```

| Package | Role (SASE name) | What it does |
|---|---|---|
| `api` | engine API | HTTPS with client certificates; per-caller roles, resource scopes and rate limits; strict JSON; generic errors; every call audited. `RemoteSessionAuthority` is the PEP side: pinned to the API, one deadline, any failure is a deny |
| `gateway`, `agent`, `devidp` | ZTNA | Reverse proxy in front of private apps; every request on a session is signed by the client agent and decided again; a development identity provider with passwords (PBKDF2) and a software security key (WebAuthn, simulated) |
| `swg` | Secure web gateway | Forward proxy filtering by host name: block lists, categories, look-alike names, raw IPs, internal addresses; no TLS interception |
| `casb` | CASB / DLP | SaaS reads and uploads through sessions; validated detectors (Luhn, Verhoeff, PAN, keys, tokens); block, redact or audit by classification |
| `edge`, `wire` | contracts | The shared request/result types, header protocol, wire format, TLS settings and a strict JSON reader |

A session opens only on fresh, verified MFA bound to the client's session key, and each MFA proof
opens one session. Single decisions without a session exist only for web browsing. See the
[Layer 4 report](docs/layer-4-report.md).

### The SOC loop (Layer 5)

Decisions flow back into decisions. The audit trail is stored encrypted and anchored (`siem`); detection
rules read only verified records and raise alerts, which become cases (`response`); an analyst confirms or
rejects each case with a signed verdict; playbooks then block, watch or revoke, within guard rails, through
the same signal feed the engine reads; and `analytics` replays recorded traffic through a proposed policy
(What-If), calibrates probabilities and measures accuracy on the same trail. See the
[Layer 5 report](docs/layer-5-report.md).

### The SOC platform (Layer 5.2)

The SOC loop gets the tools an analyst works in, and they are one system with the loop, not beside it. Collectors
(`siem.platform`) bring in firewall syslog, signed endpoint batches and cloud logs and write them into the same
audit chain as Dwarpal's own decisions; one search language serves analysts and correlation rules; UEBA (`ueba`)
learns what is normal for each person, device and peer group with statistics that can be checked by hand and ranks
alerts P1 to P4; the SOAR (`soar`) turns signed verdicts into guarded actions, including isolating a device that the
device's own signed acknowledgement confirms; and the SOC API (`socapi`) serves queue, cases, risk, search and
reports over mutual TLS. Evidence that anybody on the network could have forged may be watched and ranked, but never
triggers a destructive action. See the [Layer 5.2 report](docs/layer-5-2-report.md).

### The lab (Layer 6)

`bin\lab.cmd` (or `bin/lab.sh`) starts Dwarpal on a simulated organisation with a browser console: an Overview, one
Cases page (open cases ranked P1 to P4, with signed decisions and a two-analyst confirm for protected targets), Response,
an audit explorer that verifies the chain, and a Scenario lab that starts three attacks in plain words with the result and
the buttons to respond on the same page. Hunt, entity risk, the ATT&CK map and scans open from buttons. Administrators get
two-person policy changes and privileged access. It is built to a stated baseline (OWASP ASVS, NIST SP 800-53 and
800-207, SOC 2, ISO 27001) and costs nothing to run. See the [Layer 6 report](docs/layer-6-report.md) and the
[runbook](docs/runbooks/lab.md).

### Identity and access (the directory, the vault, elevation)

The lab keeps its people, roles, access grants and approvals in **PostgreSQL** behind one small data-access layer (prepared
statements only). HR raises joiners and leavers; the administrator ticks the access to grant; sensitive access needs an
administrator **and** a lead; a second administrator approves privileged changes; privileged actions need an **elevation**
(a reason, plus the device passkey once one is registered; PIN too with `--simple off`; 10 real minutes); and a hidden, sealed **vault** holds each person's switched-off emergency
password for a severe situation. Every step is an audit record that nobody can edit or delete.

* [Setup guide](docs/setup.md) and [dependencies](docs/dependencies.md)
* [How it is built](docs/iam-architecture.md), including the roles, the single-tester note and the known limitations
* [Requirements coverage](docs/requirements-coverage.md) and the [stage checklist](docs/iam-stage-links.md)
* [A 10-minute demo walkthrough](docs/demo-walkthrough.md)

### The maths

- **M3, Bayes with base rate** (Axelsson 2000): `logit P(attack|x) = logit P(attack) + Σ ln LR_k`
- **M2, cost-optimal action** (after Elkan 2001, three-action extension):
  step up when `p > C_F / (C_F + C_B(1-β))`, deny when `p > (C_D-C_F) / (C_D-C_F+β·C_B)`.
  `β` = probability an attacker passes step-up, so weaker MFA makes the engine deny sooner.
- **M1, novelty likelihood ratios** (adapted from Freeman et al. 2016): `P(new|legit) = (k+1)/(w+2)`
  over the last 200 logins, backing off IP -> ASN -> country; plus IP reputation (Freeman's p(attack|x)).
- **M4, Beta reputation** (Josang & Ismail 2002): `E = (r+1)/(r+s+2)`, with half-life forgetting.
- **M6, circular login time:** circular kernel density (von Mises kernels) vs uniform; handles several daily habits.
- **M7, impossible travel:** haversine distance minus both GeoIP accuracy radii, over elapsed time.
- **Failure bursts:** Poisson likelihood ratio for brute force, password spray and org-wide surges, clamped at zero.

Reports: [Layer 1](docs/layer-1-report.md), [Layer 2](docs/layer-2-report.md), [Layer 3](docs/layer-3-report.md),
[Layer 4](docs/layer-4-report.md), [Layer 5](docs/layer-5-report.md), [Layer 5.2](docs/layer-5-2-report.md), [Layer 6](docs/layer-6-report.md),
and the full [project state](docs/project-state.md).

## Build and test

Requires **JDK 25 LTS** and Maven 3.9+ (the build refuses older JDKs with a clear message).

```bash
git config core.hooksPath .githooks   # once per clone: local secret / bidi pre-commit checks
mvn verify                       # compile, tests (incl. abuse cases), coverage gate
mvn spotbugs:check               # SAST with FindSecBugs
mvn cyclonedx:makeAggregateBom   # SBOM -> target/bom.json
```

See [SECURITY.md](SECURITY.md), [docs/threat-model.md](docs/threat-model.md) and the full
[report on layers 1 and 2](docs/report-layers-1-2.md).

# Multi-Agent Courtroom & Debate Simulator

A multi-agent framework that simulates a trial, or a formal debate. Every participant in the courtroom
is its own agent with its own persona, its own private knowledge, and **its own model
configuration**, so each role can later be backed by a separately trained model.

| Role | Sees | Default model (prototype) |
|---|---|---|
| Presiding judge | case caption, public case file, record | Opus-class |
| Plaintiff / prosecution counsel | public file + **their side's privileged theory** | Sonnet-class |
| Defense counsel | public file + **their side's privileged theory** | Sonnet-class |
| Plaintiff witness | only **their own memory** | Haiku-class |
| Defense witness | only **their own memory** | Haiku-class |
| Jury foreperson | **only what was said on the record** | Sonnet-class |
| Court clerk | caption | Haiku-class |

Two legal systems are built in:

- **United States** (jury trial): call to order → openings → direct and cross-examination of each
  side's witness → closings → jury instructions → jury deliberation and verdict → judgment.
- **India** (bench trial, no jury): calling of the case → opening of the case → examination-in-chief and
  cross-examination → final arguments → a reasoned judgment by the judge. Advocates wear bands, the court is
  addressed as "Your Honour", and the law is Indian (BNS, Evidence Act / BSA, Contract Act).

A third format, **Debate** (Oxford-style), runs on the same engine with the roles recast: the timekeeper opens,
the Chair (moderator) introduces the motion, each team's lead speaker gives an opening speech, each team's expert
gives evidence and faces **crossfire** from the other team's lead, both teams close (the Proposition has the last
word), and a panel of three adjudicators decides whether the motion carries or falls. Debates use their own prompts
(no courtroom language, no legal citations, no objections), and each team's case stays private to that team.
Three motions ship with it (smartphones in schools, AI and jobs, board exams in India) and visitors can table their own.

Examinations run question by question. After each question the opposing counsel may object, the judge rules
(sustained or overruled), a sustained objection forces a rephrase, and the examiner ends with "No further questions".

**Grounding.** `shared/law.json` is a small curated library of authorities (Federal Rules of Evidence, the
Restatement, the Defend Trade Secrets Act; the Bharatiya Nyaya Sanhita, the Indian Evidence Act, the Indian Contract Act
and others). The judge and counsel are given only the authorities relevant to the case, told to cite only those, and
every citation in every turn is checked against the library. Unverified citations are flagged in the transcript
and in the debrief.

**In the UI:** court-pace playback with a skip button, a different voice per role (Claude voices in the
claude.ai preview, the browser's voices elsewhere) and gavel sounds, a case debrief (floor time, questions,
objections, citations, admissions on cross, and an optional consultant's read by a model), and a strategy lab
that reruns the same case with different advocacy styles and compares win rates.

## Layout

```
shared/courtroom.json   Single source of truth: roles, personas, model per role, legal systems and
                        their procedures, prompt templates, sample cases. Read by both engines.
shared/law.json         Curated legal authorities for grounding and citation checks.
agents/                 CourtAgent (role + persona + its own model adapter) and prompt templating
models/                 Adapters: anthropic, groq, openai, openai_compat (vLLM/TGI, for fine-tuned
                        models), lmstudio, ollama, mock (offline scripted lines)
backend/                FastAPI: orchestrator, SSE trial streaming, SQLite store of finished trials
evaluation/             Trial metrics (floor balance, questions asked, fallbacks)
frontend/               React courtroom UI (illustrated court scene + reporter's transcript)
tests/                  pytest suite (runs fully offline with the mock provider)
```

## Run it

```bash
pip install -r requirements-dev.txt
cd frontend && npm install && npm run build && cd ..
uvicorn backend.main:app --port 8000      # open http://localhost:8000
```

Set `ANTHROPIC_API_KEY` (or `OPENAI_API_KEY`) to use real models. Without a key, each turn falls
back to a scripted line from the case file and is flagged in the transcript. For UI development,
run `npm run dev` in `frontend/` (it proxies `/api` to port 8000).

The UI has three engines:

- **Python server**: the FastAPI orchestrator runs the trial, with each role on its configured provider.
- **Claude models (live)**: when the page is opened as a claude.ai artifact, the trial runs in the browser
  and each role calls Claude at its own model tier. Build it with `npm run build:artifact`.
- **Scripted demo**: no model at all; useful for UI work.

## Deploy (Render, served at /courtroom on the portfolio)

`render.yaml` is a Render Blueprint: Render → New → Blueprint → pick this repo → paste `GROQ_API_KEY`
(free at console.groq.com) → Apply. It creates one web service, `multi-agent-courtroom`, that serves the
UI and API under `/courtroom`. The portfolio (U-Harshitha/Portfolio) proxies
`https://harshitha-upadhyayula.vercel.app/courtroom` to it with a rewrite in its `vercel.json`.

On the server every role runs on `COURT_PROVIDER` (Groq by default) and the role's tier picks its model:
judge `COURT_MODEL_COMPLEX`, counsel and jury `COURT_MODEL_DEFAULT`, witnesses and clerk `COURT_MODEL_QUICK`.
In server mode the browser drives the trial one turn at a time (`POST /api/turn`), so no single request
runs long enough to hit a proxy timeout. The free Render plan sleeps when idle, so the first visit after a
quiet spell takes about 30 to 60 seconds to wake it.

### Production settings

| Variable | Default | What it does |
|---|---|---|
| `COURT_PUBLIC` | on when `COURT_BASE_PATH` is set | Visitors cannot choose a role's model, provider or endpoint; `/api/trial*`, `/api/trials*` and the API docs are off; rate limits apply; provider errors are reduced to a short reason. |
| `COURT_RATE_PER_MIN` / `COURT_RATE_PER_DAY` | 45 / 1200 when public (render.yaml: 40 / 400) | Live model calls per visitor. Over the limit the API answers 429 and the UI keeps the trial going on scripted lines, with a notice. |
| `COURT_DAILY_CAP` | 12000 when public (render.yaml: 2000) | Live model calls per day across all visitors, to protect the Groq quota. |
| `COURT_CORS_ORIGINS` | `*` | Origins allowed to call the API cross-site. The portfolio proxies same-origin, so this only matters for other sites. |
| `COURT_MODEL_TIMEOUT` | 40 | Seconds to wait for one model reply. Rate-limited or failing calls are retried once, then the turn falls back to a scripted line. |

Other safeguards: custom cases and motions are normalised with length caps before they reach a prompt;
role persona text is capped at 800 characters; security headers on every response; fingerprinted assets are
cached for a year and `index.html` is never cached; one log line per turn (no transcript text) for monitoring.

### Launch checklist

1. In Render, check the service's Environment has `COURT_PUBLIC=1` and the rate-limit variables from `render.yaml`
   (Blueprint → Sync if they are missing) and that `GROQ_API_KEY` is set.
2. Open `https://multi-agent-courtroom.onrender.com/courtroom/api/health`: it should show `"public": true` and
   `"models_ready": true`.
3. Open `https://harshitha-upadhyayula.vercel.app/courtroom`, pick **Hosted models (live)**, run one trial and one
   debate. Lines marked "fallback" mean a model call failed (usually the Groq quota); the trial still finishes.
4. To avoid cold starts on launch day, open the health URL a minute before sharing the link, or point an uptime
   monitor at it. Render's free plan gives 750 instance hours a month shared across all free services.

API: `GET /api/health`, `GET /api/config`, `GET /api/providers`, `POST /api/turn`, `POST /api/analyze`, and, when not
public, `POST /api/trial`, `POST /api/trial/stream` (SSE), `GET /api/trials`, `GET /api/trials/{id}`. A request can name
a sample `case_id` or send a full custom `case`, plus per-role overrides (models only when not public):

```json
{"case_id": "state-v-okafor",
 "roles": {"defense_counsel": {"persona_id": "aggressive",
                               "model": {"provider": "openai_compat", "model": "defense-lora",
                                         "base_url": "http://localhost:8001/v1"}}}}
```

Tests: `pip install -r requirements-dev.txt && python -m pytest -q`

## Roadmap: separately trained models per role

The prototype already routes every role to its own model, so the switch from prompted personas
to trained models only changes configuration. The recommended path:

1. **Serving.** One open base model (Llama 3.1 8B or Qwen 2.5 7B class) on vLLM with one LoRA adapter
   per role (`judge-lora`, `plaintiff-lora`, `defense-lora`, `witness-lora`, `jury-lora`). Each role
   points at its adapter through the `openai_compat` provider. One GPU serves all roles.
2. **Supervised fine-tuning, per role.** Build role-specific datasets: judges from court opinions and
   bench rulings, advocates from oral-argument and trial transcripts (split by side), and witnesses from
   deposition and examination Q&A. Use real public corpora such as CourtListener, the Caselaw Access
   Project and Oyez, or the Indian Kanoon equivalents for Indian law. Train each LoRA only on its own
   role's turns, so the plaintiff and defense models learn genuinely different behaviour.
3. **Adversarial preference tuning.** Run thousands of simulated trials (this repo already stores them
   in `data/trials.db`). Have a strong fixed judge model score each advocate's turns. Then use DPO to
   prefer the turns that won, always against the current opponent, which is a self-play loop.
   Swap sides on the same case to cancel out case bias.
4. **Grounding.** Add retrieval over statutes and precedent for the judge and counsel, and a citation
   checker, so arguments cite real law instead of invented law.
5. **Evaluation.** Track verdict agreement with real case outcomes, side-swap consistency (the same
   facts with the parties swapped should get the mirror verdict), judge neutrality, and hallucinated
   citations.

# Multi-Agent Courtroom Simulator

A multi-agent framework that simulates a trial. Every participant in the courtroom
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
pip install -r requirements.txt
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
runs long enough to hit a proxy timeout. The free Render plan sleeps when idle, so the first visit takes
about 30 seconds to wake it.

API: `GET /api/config`, `GET /api/providers`, `POST /api/turn`, `POST /api/analyze`, `POST /api/trial`, `POST /api/trial/stream` (SSE),
`GET /api/trials`, `GET /api/trials/{id}`. A trial request can name a sample `case_id` or send a full
custom `case`, plus per-role overrides:

```json
{"case_id": "state-v-okafor",
 "roles": {"defense_counsel": {"persona_id": "aggressive",
                               "model": {"provider": "openai_compat", "model": "defense-lora",
                                         "base_url": "http://localhost:8001/v1"}}}}
```

Tests: `python -m pytest -q`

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

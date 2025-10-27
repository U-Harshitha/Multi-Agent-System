export async function fetchAgents() {
  const res = await fetch('/agents');
  return res.json();
}

export async function runDebate(question: string, agents: any[], rounds: number) {
  const res = await fetch('/debate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, agents, rounds })
  });
  return res.json();
}

export async function runBatch(samples: any[]) {
  const res = await fetch('/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(samples)
  });
  return res.json();
}

export async function fetchAnalytics() {
  const res = await fetch('/analytics');
  return res.json();
}

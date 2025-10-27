import React from 'react';

interface Agent {
  name: string;
  role: string;
  bias: string;
  llm: string;
}

interface Props {
  agents: Agent[];
  setAgents: (agents: Agent[]) => void;
}

const llmOptions = ["openai", "ollama", "lmstudio"];

const AgentConfigEditor: React.FC<Props> = ({ agents, setAgents }) => {
  const handleChange = (idx: number, field: keyof Agent, value: string) => {
    const updated = agents.map((a, i) => i === idx ? { ...a, [field]: value } : a);
    setAgents(updated);
  };
  return (
    <div className="bg-white rounded shadow p-4 mb-4">
      <h2 className="font-semibold mb-2">Agent Configurations</h2>
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th>Name</th><th>Role</th><th>Bias</th><th>LLM</th>
          </tr>
        </thead>
        <tbody>
          {agents.map((agent, idx) => (
            <tr key={agent.name}>
              <td><input value={agent.name} onChange={e => handleChange(idx, 'name', e.target.value)} className="border rounded px-1" /></td>
              <td><input value={agent.role} onChange={e => handleChange(idx, 'role', e.target.value)} className="border rounded px-1" /></td>
              <td><input value={agent.bias} onChange={e => handleChange(idx, 'bias', e.target.value)} className="border rounded px-1" /></td>
              <td>
                <select value={agent.llm} onChange={e => handleChange(idx, 'llm', e.target.value)} className="border rounded px-1">
                  {llmOptions.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default AgentConfigEditor;

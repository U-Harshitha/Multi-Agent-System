import React, { useState } from 'react';
import { fetchAgents, runDebate, fetchAnalytics } from './api';
import AgentConfigEditor from './components/AgentConfigEditor';
import QuestionInput from './components/QuestionInput';
import AgentStream from './components/AgentStream';
import ArbiterVerdict from './components/ArbiterVerdict';
import AnalyticsPanel from './components/AnalyticsPanel';

const App: React.FC = () => {
  const [agents, setAgents] = useState<any[]>([]);
  const [question, setQuestion] = useState('');
  const [debateResult, setDebateResult] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);

  React.useEffect(() => {
    fetchAgents().then(cfg => setAgents(cfg.agents));
    fetchAnalytics().then(setAnalytics);
  }, []);

  const handleRunDebate = async () => {
    const result = await runDebate(question, agents, 3);
    setDebateResult(result);
    setAnalytics(result.analytics);
  };

  return (
    <div className="min-h-screen bg-gray-50 p-4">
      <h1 className="text-2xl font-bold mb-4">Multi-Agent Debate System</h1>
      <QuestionInput question={question} setQuestion={setQuestion} onRun={handleRunDebate} />
      <AgentConfigEditor agents={agents} setAgents={setAgents} />
      {debateResult && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
          <div>
            <h2 className="font-semibold mb-2">Agent Streams</h2>
            {agents.map(agent => (
              <AgentStream key={agent.name} agent={agent} debateResult={debateResult} />
            ))}
          </div>
          <div>
            <ArbiterVerdict verdict={debateResult.arbiter} />
            <AnalyticsPanel analytics={analytics} />
          </div>
        </div>
      )}
    </div>
  );
};

export default App;

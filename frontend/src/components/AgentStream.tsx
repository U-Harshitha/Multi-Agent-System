import React from 'react';

interface Props {
  agent: any;
  debateResult: any;
}

const AgentStream: React.FC<Props> = ({ agent, debateResult }) => {
  const name = agent.name;
  const rounds = debateResult.rounds || [];
  return (
    <div className="mb-2 p-2 border rounded bg-gray-100">
      <h3 className="font-bold">{name}</h3>
      {rounds.map((round: any, idx: number) => (
        <div key={idx} className="text-xs">
          <div><span className="font-semibold">Round {idx + 1}:</span></div>
          {round.answers && round.answers[name] && (
            <div>Answer: {round.answers[name].answers[0]?.text}</div>
          )}
          {round.critiques && round.critiques[name] && (
            <div>Critiques: {JSON.stringify(round.critiques[name].critiques)}</div>
          )}
          {round.refinements && round.refinements[name] && (
            <div>Refinement: {round.refinements[name].refinements[0]?.text}</div>
          )}
        </div>
      ))}
    </div>
  );
};

export default AgentStream;

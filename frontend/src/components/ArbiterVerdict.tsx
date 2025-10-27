import React from 'react';

const ArbiterVerdict: React.FC<{ verdict: any }> = ({ verdict }) => (
  <div className="bg-green-50 border rounded p-2 mb-4">
    <h2 className="font-semibold">Arbiter Verdict</h2>
    <div><strong>Decision:</strong> {verdict.verdict}</div>
    <div><strong>Confidence:</strong> {verdict.confidence}</div>
    <div><strong>Accuracy:</strong> {verdict.accuracy}</div>
    <div className="text-xs mt-2"><strong>Reasoning Trace:</strong> {JSON.stringify(verdict.trace)}</div>
  </div>
);

export default ArbiterVerdict;

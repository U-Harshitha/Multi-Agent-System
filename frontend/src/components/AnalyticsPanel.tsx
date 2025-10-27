import React from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';

const AnalyticsPanel: React.FC<{ analytics: any }> = ({ analytics }) => {
  if (!analytics) return null;
  const agreementData = analytics.agreement_matrix?.map((row: any, i: number) => ({ agent: `A${i+1}`, agreement: row[i] })) || [];
  return (
    <div className="bg-white rounded shadow p-2 mb-4">
      <h2 className="font-semibold">Analytics</h2>
      <div>Consensus Score: {analytics.consensus}</div>
      <div>Contradiction Penalty: {analytics.contradiction}</div>
      <div>Hallucination Likelihood: {analytics.hallucination}</div>
      <h3 className="mt-2 font-semibold">Agreement Matrix</h3>
      <table className="text-xs mb-2">
        <tbody>
          {analytics.agreement_matrix?.map((row: any, i: number) => (
            <tr key={i}>{row.map((cell: any, j: number) => <td key={j} className="border px-1">{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <ResponsiveContainer width="100%" height={120}>
        <BarChart data={agreementData}>
          <XAxis dataKey="agent" />
          <YAxis />
          <Tooltip />
          <Bar dataKey="agreement" fill="#8884d8" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

export default AnalyticsPanel;

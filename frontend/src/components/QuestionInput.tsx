import React from 'react';

interface Props {
  question: string;
  setQuestion: (q: string) => void;
  onRun: () => void;
}

const QuestionInput: React.FC<Props> = ({ question, setQuestion, onRun }) => (
  <div className="flex gap-2 mb-4">
    <input
      className="border rounded px-2 py-1 flex-1"
      value={question}
      onChange={e => setQuestion(e.target.value)}
      placeholder="Enter your question..."
    />
    <button className="bg-blue-600 text-white px-4 py-1 rounded" onClick={onRun}>
      Debate
    </button>
  </div>
);

export default QuestionInput;

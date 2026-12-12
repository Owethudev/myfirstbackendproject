import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { answerHelpQuestion, suggestedHelpQuestions } from "../services/helpAnswers.ts";

const maxQuestionLength = 240;
type Reply = ReturnType<typeof answerHelpQuestion>;

export function SupportChat() {
  const [question, setQuestion] = useState("");
  const [replies, setReplies] = useState<{ id: number; reply: Reply }[]>([]);
  const nextReply = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  function ask(value: string) {
    if (!value.trim()) return;
    const reply = answerHelpQuestion(value.trim());
    const id = nextReply.current++;
    setReplies((previous) => [...previous.slice(-2), { id, reply }]);
    setQuestion("");
    input.current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    ask(question);
  }

  return (
    <section className="snpl-help-list snpl-support-chat" aria-labelledby="snpl-support-chat-title">
      <div>
        <h2 id="snpl-support-chat-title">Ask SNPL PORT</h2>
        <p id="snpl-support-chat-description">Get quick answers from the help guides. Questions stay in this browser and are not saved. Don’t enter private details.</p>
      </div>
      <div className="snpl-support-chat-suggestions" aria-label="Suggested questions">
        {suggestedHelpQuestions.map((suggestion) => (
          <button key={suggestion} type="button" className="group-filter-button" onClick={() => ask(suggestion)}>{suggestion}</button>
        ))}
      </div>
      <div role="log" aria-label="SNPL PORT answers" aria-live="polite">
        {replies.map(({ id, reply }) => (
          <div className="snpl-support-chat-reply" key={id}>
            <p>{reply.answer}</p>
            <Link to={reply.href}>{reply.linkLabel}</Link>
          </div>
        ))}
      </div>
      <form onSubmit={submit}>
        <label htmlFor="snpl-support-question">Your question</label>
        <div className="snpl-support-chat-input">
          <input id="snpl-support-question" ref={input} type="text" autoComplete="off"
            aria-describedby="snpl-support-chat-description" maxLength={maxQuestionLength}
            value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="e.g. How do I join a group?" />
          <button type="submit" className="group-filter-button" disabled={!question.trim()}>Ask</button>
        </div>
      </form>
    </section>
  );
}

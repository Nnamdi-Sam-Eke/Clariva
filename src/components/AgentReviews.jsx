import { useState } from 'react';
import { MAX_REPLY_TEXT, MAX_REVIEW_TEXT } from '../lib/agentReviews';

const fmt = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function Stars({ value }) {
  return (
    <span className="agent-stars" role="img" aria-label={`${value} out of 5 stars`}>
      {'★'.repeat(value)}<span className="agent-stars-off">{'★'.repeat(5 - value)}</span>
    </span>
  );
}

function ReplyForm({ review, onReply }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    const problem = await onReply(review.id, text);
    if (problem) setError(problem); else { setText(''); setError(''); }
  };
  return (
    <form className="agent-reply-form" onSubmit={submit}>
      <label>Reply publicly
        <textarea value={text} rows={2} maxLength={MAX_REPLY_TEXT} onChange={(event) => setText(event.target.value)} aria-label={`Reply to ${review.ownerName}`} />
      </label>
      {error && <div className="booking-error" role="alert">{error}</div>}
      <button className="btn btn-ghost" type="submit">Post reply</button>
    </form>
  );
}

/** Reviews of an agent by the owners they work for, with the agent’s public replies. */
export default function AgentReviews({
  agentName, reviews, summary, canReview, isOwnProfile, myOwnerId, onSave, onDelete, onReply,
}) {
  const mine = reviews.find((review) => review.ownerId === myOwnerId);
  const [rating, setRating] = useState(mine ? mine.rating : 0);
  const [text, setText] = useState(mine?.text || '');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const first = agentName.split(' ')[0];

  const submit = async (event) => {
    event.preventDefault();
    const problem = await onSave({ rating, text });
    if (problem) { setError(problem); return; }
    setError('');
    setEditing(false);
  };
  const showForm = canReview && (!mine || editing);

  return (
    <section className="profile-reviews card" aria-label={`Reviews of ${agentName}`}>
      <div className="profile-section-title">
        <div>
          <h2>Reviews from owners</h2>
          <span>{summary.count ? `★ ${summary.average} · ${summary.count} review${summary.count === 1 ? '' : 's'}` : 'No owner reviews yet'}</span>
        </div>
      </div>

      {reviews.length === 0 && !canReview && (
        <p className="readonly-note">Owners who work with {first} can leave a review here.</p>
      )}

      <ul className="agent-review-list">
        {[...reviews].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((review) => (
          <li key={review.id} className="agent-review">
            <div className="agent-review-head">
              <strong>{review.ownerName}</strong>
              <Stars value={review.rating} />
              <span className="readonly-note">{fmt(review.createdAt)}{review.updatedAt ? ' · edited' : ''}</span>
            </div>
            {review.text && <p>{review.text}</p>}
            {review.reply && (
              <div className="agent-review-reply">
                <strong>Reply from {first}</strong>
                <p>{review.reply.text}</p>
              </div>
            )}
            {isOwnProfile && !review.reply && <ReplyForm review={review} onReply={onReply} />}
            {review.ownerId === myOwnerId && !editing && (
              <div className="day-controls-buttons">
                <button type="button" className="chip-link" onClick={() => { setRating(review.rating); setText(review.text || ''); setEditing(true); }}>Edit my review</button>
                <button type="button" className="chip-link" onClick={onDelete.bind(null, review.id)}>Delete my review</button>
              </div>
            )}
          </li>
        ))}
      </ul>

      {showForm && (
        <form className="agent-review-form" onSubmit={submit}>
          <fieldset>
            <legend>{mine ? 'Update your review' : `Review ${first}`}</legend>
            <div className="agent-rating-input">
              {[1, 2, 3, 4, 5].map((value) => (
                <label key={value} className={rating >= value ? 'on' : ''}>
                  <input type="radio" name="agent-rating" value={value} checked={rating === value} onChange={() => setRating(value)} />
                  <span aria-hidden="true">★</span>
                  <span className="sr-only">{value} star{value === 1 ? '' : 's'}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label>Your experience <span className="readonly-note">(optional)</span>
            <textarea value={text} rows={3} maxLength={MAX_REVIEW_TEXT} onChange={(event) => setText(event.target.value)} />
          </label>
          {error && <div className="booking-error" role="alert">{error}</div>}
          <div className="day-controls-buttons">
            <button className="btn btn-primary" type="submit">{mine ? 'Save changes' : 'Post review'}</button>
            {mine && <button className="btn btn-ghost" type="button" onClick={() => setEditing(false)}>Cancel</button>}
          </div>
        </form>
      )}
    </section>
  );
}

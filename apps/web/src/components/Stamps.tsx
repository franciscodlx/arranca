import type { LoyaltyView } from '../api';

/** Tarjeta de sellos. El texto lo dice todo; los círculos son decorativos. */
export function Stamps({ loyalty }: { loyalty: LoyaltyView }) {
  const filled = loyalty.rewardsAvailable > 0 && loyalty.progress === 0 ? loyalty.goal : loyalty.progress;
  return (
    <div className="stamps">
      <p className="stamps-text">
        <strong>
          {filled} de {loyalty.goal} sellos
        </strong>
        {loyalty.rewardsAvailable > 0 &&
          ` · ${loyalty.rewardsAvailable} recompensa${loyalty.rewardsAvailable > 1 ? 's' : ''} lista${loyalty.rewardsAvailable > 1 ? 's' : ''}`}
      </p>
      <ol className="stamp-row" aria-hidden="true">
        {Array.from({ length: loyalty.goal }, (_, i) => (
          <li key={i} className={i < filled ? 'on' : ''}>
            {i < filled ? '★' : ''}
          </li>
        ))}
      </ol>
    </div>
  );
}

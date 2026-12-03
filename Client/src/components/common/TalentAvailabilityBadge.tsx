import './talent-availability.css';

export default function TalentAvailabilityBadge({ label }: { label?: string }) {
  if (!label) return null;
  const normalized = label.trim().toLowerCase();
  const available = normalized === 'available now' || normalized === 'available';
  const unavailable = normalized === 'not available';
  return <span className={'talent-availability-badge ' + (available ? 'is-available' : unavailable ? 'is-unavailable' : '')}>
    {available ? 'Available' : label}
  </span>;
}

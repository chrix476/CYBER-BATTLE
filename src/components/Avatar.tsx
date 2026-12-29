export function Avatar({
  username,
  avatarUrl,
  size = 'sm',
}: {
  username: string;
  avatarUrl?: string | null;
  size?: 'sm' | 'lg';
}) {
  const initials = (username || '?').slice(0, 2).toUpperCase();
  return (
    <span className={`avatar ${size === 'lg' ? 'avatar-lg' : ''}`} aria-hidden="true">
      {avatarUrl ? (
        <img src={avatarUrl} alt={username} loading="lazy" />
      ) : (
        initials
      )}
    </span>
  );
}

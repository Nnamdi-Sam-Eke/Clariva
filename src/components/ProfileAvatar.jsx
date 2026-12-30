function initials(name = '') {
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'C';
}

export default function ProfileAvatar({ person, name = person?.name || 'Clariva member', className = 'profile-mini-avatar' }) {
  return (
    // The initials are drawn by CSS (data-initials), so they are never read out or counted as the button's visible text.
    <span className={className} aria-hidden="true" data-initials={person?.photoURL ? undefined : initials(name)}>
      {person?.photoURL ? <img src={person.photoURL} alt="" /> : null}
    </span>
  );
}

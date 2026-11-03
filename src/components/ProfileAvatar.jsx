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
    <span className={className} aria-hidden="true">
      {person?.photoURL
        ? <img src={person.photoURL} alt="" />
        : initials(name)}
    </span>
  );
}

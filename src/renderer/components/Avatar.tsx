import React, { useState } from 'react';

interface AvatarProps {
  title: string;
  url: string | null | undefined;
  size: number;
}

export const Avatar: React.FC<AvatarProps> = ({ title, url, size }) => {
  const [failed, setFailed] = useState(false);
  const initial = (title.trim()[0] ?? '?').toUpperCase();

  return (
    <div
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.39),
      }}
      aria-hidden="true"
    >
      <span>{initial}</span>
      {url && !failed && (
        <img
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
};

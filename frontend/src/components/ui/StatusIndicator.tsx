import React from 'react';
import { Badge, type BadgeStatus } from './Badge';

export interface StatusIndicatorProps {
  status: BadgeStatus;
  label?: string;
  className?: string;
}

export const StatusIndicator: React.FC<StatusIndicatorProps> = ({
  status,
  label,
  className = '',
}) => {
  return (
    <Badge status={status} className={className}>
      {label}
    </Badge>
  );
};

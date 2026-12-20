import React from 'react';
import type {
  ConfirmationDecision,
  ConfirmationRequest
} from '../../../electron/windows/riskClassifier';

export interface ConfirmationCardProps {
  request: ConfirmationRequest;
  onRespond: (requestId: string, decision: ConfirmationDecision) => void;
  compact?: boolean;
}

export const ConfirmationCard: React.FC<ConfirmationCardProps> = ({
  request,
  onRespond,
  compact = false
}) => {
  return (
    <div
      className={compact ? 'confirmation-popover-compact' : 'confirmation-banner'}
      role="alertdialog"
      aria-label="ConfirmationRequest do ComputerUseMode"
      data-testid={compact ? 'mascot-confirmation-popover' : 'main-confirmation-request'}
    >
      <div className="confirmation-header">
        <strong>Confirmação necessária</strong>
        <span className="confirmation-badge">Nível 2</span>
      </div>
      <p className="confirmation-summary">{request.summary}</p>
      {!compact && <p className="confirmation-reason">{request.riskReason}</p>}
      <p className="confirmation-voice-hint">
        Clique ou diga <strong>&ldquo;confirmar&rdquo;</strong> / <strong>&ldquo;cancelar&rdquo;</strong>
      </p>
      <div className="confirmation-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onRespond(request.id, 'confirm')}
        >
          Confirmar
        </button>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => onRespond(request.id, 'cancel')}
        >
          Cancelar
        </button>
      </div>
    </div>
  );
};

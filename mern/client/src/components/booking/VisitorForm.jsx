import React, { useState } from 'react';
import { VALIDATION_RULES } from '../../constants/appConfig';
import { sanitizeDigits } from '../../utils/formatters';
import { useLanguage } from '../../hooks/useLanguage';
import FormField from '../common/FormField';

const QUICK_MEMBER_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8];

export default function VisitorForm({
  familyName,
  onFamilyNameChange,
  leadPhone,
  onLeadPhoneChange,
  accessPin,
  onAccessPinChange,
  memberCount,
  onMemberCountChange,
  onExactCount,
  onMemberCountBlur,
  members,
  onMemberChange,
  onAddMember,
  onRemoveMember,
  isAuthenticated = false,
  fieldErrors = {}
}) {
  const { copy } = useLanguage();
  const vf = copy.booking?.visitorForm || {};
  const [showPin, setShowPin] = useState(false);

  return (
    <div>
      <FormField label={vf.familyNameLabel || 'Family / Group Name (Parivar ka Naam)'} error={fieldErrors.familyName}>
        <input
          type="text"
          required
          value={familyName}
          placeholder={vf.familyNamePlaceholder || 'e.g. Sharma Parivar or Personal Visit'}
          onChange={e => onFamilyNameChange(e.target.value)}
        />
      </FormField>

      <FormField
        label={vf.leadPhoneLabel || 'Lead Mobile Number (10 digits)'}
        error={fieldErrors.leadPhone}
        hint={vf.leadPhoneHint || 'Used as emergency contact and for booking confirmation.'}
      >
        <input
          type="tel"
          inputMode="numeric"
          required
          maxLength={10}
          value={leadPhone}
          placeholder={vf.leadPhonePlaceholder || 'e.g. 9876543210'}
          onChange={e => onLeadPhoneChange(sanitizeDigits(e.target.value, 10))}
        />
      </FormField>

      <FormField label={vf.memberCountLabel || `Number of Visitors (Max ${VALIDATION_RULES.MAX_MEMBERS})`}>
        <input
          type="number"
          min={1}
          max={VALIDATION_RULES.MAX_MEMBERS}
          required
          value={memberCount}
          onChange={onMemberCountChange}
          onBlur={onMemberCountBlur}
        />
        <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: '0.8rem', color: 'var(--ink-soft)', marginRight: '2px' }}>
            {vf.quickSelect || 'Quick select:'}
          </span>
          {QUICK_MEMBER_COUNTS.map(num => {
            const isSelected = Number(memberCount) === num;
            return (
              <button
                key={num}
                type="button"
                className="btn-secondary"
                style={{
                  padding: '3px 10px',
                  fontSize: '0.82rem',
                  borderRadius: '14px',
                  background: isSelected ? 'var(--navy-900)' : 'var(--surface)',
                  color: isSelected ? '#ffffff' : 'var(--navy-900)',
                  borderColor: isSelected ? 'var(--navy-900)' : 'var(--border)'
                }}
                onClick={() => onExactCount(num)}
              >
                {num}
              </button>
            );
          })}
        </div>
      </FormField>

      <div style={{ marginBottom: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--ink-soft)' }}>
            {vf.pilgrimNamesHeading || 'Visitor Details'}
          </span>
          {onAddMember && members.length < VALIDATION_RULES.MAX_MEMBERS && (
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: '4px 10px', fontSize: '0.8rem' }}
              onClick={onAddMember}
            >
              + {vf.addVisitorBtn || 'Add Visitor'}
            </button>
          )}
        </div>

        {members.map((member, idx) => (
          <div key={idx} className="memberRow">
            <input
              type="text"
              aria-label={`${vf.memberNamePlaceholder || 'Visitor'} ${idx + 1}`}
              placeholder={`${vf.memberNamePlaceholder || 'Visitor Name'} ${idx + 1}`}
              required
              value={member.name}
              onChange={e => onMemberChange(idx, 'name', e.target.value)}
            />
            <label className="checkboxLabel">
              <input
                type="checkbox"
                checked={member.hasPhone}
                onChange={e => onMemberChange(idx, 'hasPhone', e.target.checked)}
              />
              {vf.hasPhone || 'Has phone?'}
            </label>
            {onRemoveMember && members.length > 1 && (
              <button
                type="button"
                className="btn-remove-member"
                aria-label={`${vf.removeVisitorBtn || 'Remove'} ${idx + 1}`}
                onClick={() => onRemoveMember(idx)}
              >
                {vf.removeVisitorBtn || 'Remove'}
              </button>
            )}
          </div>
        ))}
        {fieldErrors.members && <span className="form-field-error">{fieldErrors.members}</span>}
      </div>

      <FormField
        label={
          isAuthenticated
            ? (vf.accessPinOptionalLabel || 'Optional Recovery Access PIN (4-6 digits, optional when signed in)')
            : (vf.accessPinRequiredLabel || 'Create Personal Access PIN (4-6 digits to view or cancel pass)')
        }
        error={fieldErrors.accessPin}
        hint={
          isAuthenticated
            ? (vf.accessPinOptionalHint || 'Signed-in bookings appear automatically in My Bookings. Adding a PIN is optional.')
            : (vf.accessPinRequiredHint || 'Choose a private 4-6 digit PIN you will remember to retrieve or cancel this booking.')
        }
      >
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <input
            type={showPin ? 'text' : 'password'}
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={VALIDATION_RULES.PIN_MAX_LENGTH}
            required={!isAuthenticated}
            value={accessPin}
            onChange={e => onAccessPinChange(sanitizeDigits(e.target.value, VALIDATION_RULES.PIN_MAX_LENGTH))}
            placeholder={
              isAuthenticated
                ? (vf.accessPinOptionalPlaceholder || 'Optional 4-6 digit PIN')
                : (vf.accessPinPlaceholder || 'Create 4-6 digit PIN')
            }
          />
          <button
            type="button"
            className="btn-secondary"
            style={{ whiteSpace: 'nowrap', marginTop: '6px', padding: '10px 12px', fontSize: '0.8rem' }}
            onClick={() => setShowPin(prev => !prev)}
          >
            {showPin ? (vf.hidePin || 'Hide') : (vf.showPin || 'Show')}
          </button>
        </div>
      </FormField>
    </div>
  );
}

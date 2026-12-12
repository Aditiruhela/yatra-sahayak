import React from 'react';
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
  fieldErrors = {}
}) {
  const { copy } = useLanguage();
  const vf = copy.booking?.visitorForm || {};

  return (
    <div>
      <FormField label={vf.familyNameLabel || 'Family Name (Parivar ka Naam)'} error={fieldErrors.familyName}>
        <input
          type="text"
          required
          value={familyName}
          placeholder={vf.familyNamePlaceholder || 'e.g. Sharma Parivar'}
          onChange={e => onFamilyNameChange(e.target.value)}
        />
      </FormField>

      <FormField
        label={vf.leadPhoneLabel || 'Lead Mobile Number'}
        error={fieldErrors.leadPhone}
        hint={vf.leadPhoneHint || 'Used to retrieve your QR pass under My Bookings.'}
      >
        <input
          type="tel"
          required
          maxLength={10}
          value={leadPhone}
          placeholder={vf.leadPhonePlaceholder || 'e.g. 9876543210'}
          onChange={e => onLeadPhoneChange(sanitizeDigits(e.target.value, 10))}
        />
      </FormField>

      <FormField label={vf.memberCountLabel || `Number of Members (Max ${VALIDATION_RULES.MAX_MEMBERS})`}>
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
        <span style={{ display: 'block', fontSize: '0.88rem', fontWeight: 600, color: 'var(--ink-soft)', marginBottom: '8px' }}>
          {vf.pilgrimNamesHeading || 'Pilgrim Names Detail'}
        </span>
        {members.map((member, idx) => (
          <div key={idx} className="memberRow">
            <input
              type="text"
              placeholder={`${vf.memberNamePlaceholder || 'Member'} ${idx + 1}`}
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
          </div>
        ))}
        {fieldErrors.members && <span className="form-field-error">{fieldErrors.members}</span>}
      </div>

      <FormField
        label={vf.accessPinLabel || 'Security Access PIN (4-6 digits to view or cancel pass)'}
        error={fieldErrors.accessPin}
      >
        <input
          type="text"
          maxLength={VALIDATION_RULES.PIN_MAX_LENGTH}
          value={accessPin}
          onChange={e => onAccessPinChange(sanitizeDigits(e.target.value, VALIDATION_RULES.PIN_MAX_LENGTH))}
          placeholder={vf.accessPinPlaceholder || `Default: ${VALIDATION_RULES.DEFAULT_ACCESS_PIN}`}
        />
      </FormField>
    </div>
  );
}

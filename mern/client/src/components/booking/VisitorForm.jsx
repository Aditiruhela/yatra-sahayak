import React, { useState } from 'react';
import { VALIDATION_RULES, ITEM_LIMITS } from '../../constants/appConfig';
import { sanitizeDigits } from '../../utils/formatters';
import { useLanguage } from '../../hooks/useLanguage';
import FormField from '../common/FormField';
import { PhoneDeviceIcon, BackpackIcon, LuggageIcon, SuitcaseIcon } from '../common/Icons';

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

        {members.map((member, idx) => {
          const hasPhone = Boolean(member.hasPhone);
          const phoneVal = hasPhone
            ? (member.phoneCount === undefined || member.phoneCount === null ? 1 : member.phoneCount)
            : 0;
          const backpackVal = member.backpackCount ?? 0;
          const luggageVal = member.otherLuggageCount ?? 0;
          const suitcaseVal = member.suitcaseCount ?? 0;

          return (
            <div key={idx} className="memberItemGroup">
              <div className="memberRow">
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
                    checked={hasPhone}
                    onChange={e => onMemberChange(idx, 'hasPhone', e.target.checked)}
                  />
                  {vf.hasPhone || 'Has a Phone'}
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

              <div className="memberItemsRow" aria-label={`Belongings estimate for Visitor ${idx + 1}`}>
                <label className="itemQtyBox">
                  <span className="itemQtyLabel">
                    <PhoneDeviceIcon size={14} /> {vf.phonesCount || 'Phones'}
                  </span>
                  <input
                    type="number"
                    min={hasPhone ? 1 : 0}
                    max={hasPhone ? ITEM_LIMITS.MAX_PHONE_PER_VISITOR : 0}
                    step={1}
                    disabled={!hasPhone}
                    aria-label={`Phones for Visitor ${idx + 1}`}
                    value={phoneVal}
                    onChange={e => onMemberChange(idx, 'phoneCount', e.target.value)}
                  />
                </label>
                <label className="itemQtyBox">
                  <span className="itemQtyLabel">
                    <BackpackIcon size={14} /> {vf.backpacksCount || 'Backpacks'}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={ITEM_LIMITS.MAX_BACKPACK_PER_VISITOR}
                    step={1}
                    aria-label={`Backpacks for Visitor ${idx + 1}`}
                    value={backpackVal}
                    onChange={e => onMemberChange(idx, 'backpackCount', e.target.value)}
                  />
                </label>
                <label className="itemQtyBox">
                  <span className="itemQtyLabel">
                    <LuggageIcon size={14} /> {vf.otherLuggageCount || 'Other Luggage'}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={ITEM_LIMITS.MAX_LUGGAGE_PER_VISITOR}
                    step={1}
                    aria-label={`Other luggage for Visitor ${idx + 1}`}
                    value={luggageVal}
                    onChange={e => onMemberChange(idx, 'otherLuggageCount', e.target.value)}
                  />
                </label>
                <label className="itemQtyBox">
                  <span className="itemQtyLabel">
                    <SuitcaseIcon size={14} /> {vf.suitcasesCount || 'Large Suitcases'}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={ITEM_LIMITS.MAX_SUITCASE_PER_VISITOR}
                    step={1}
                    aria-label={`Large suitcases for Visitor ${idx + 1}`}
                    value={suitcaseVal}
                    onChange={e => onMemberChange(idx, 'suitcaseCount', e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="btn-secondary itemResetBtn"
                  onClick={() => onMemberChange(idx, '__clearItems', true)}
                >
                  {vf.noBelongingsBtn || 'No Belongings'}
                </button>
              </div>
            </div>
          );
        })}
        {fieldErrors.members && <span className="form-field-error">{fieldErrors.members}</span>}
        {fieldErrors.items && <span className="form-field-error">{fieldErrors.items}</span>}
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

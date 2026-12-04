import React from 'react';
import { Screen } from '@statewide/shared';
import { PrivacyText } from '../src/PrivacyConsent';

export default function Privacy() {
  return <Screen edges={['bottom']}><PrivacyText /></Screen>;
}

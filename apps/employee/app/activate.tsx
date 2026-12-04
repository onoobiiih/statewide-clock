// Landing page of activation links. On the web the session arrives in the URL and is picked up
// automatically; the root layout then asks the person to create a personal password.
import React from 'react';
import { Redirect } from 'expo-router';

export default function Activate() {
  return <Redirect href="/" />;
}

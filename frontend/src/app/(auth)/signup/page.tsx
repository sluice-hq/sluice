import { AuthShell } from '@/components/auth/AuthShell';
import { SignupForm } from '@/components/auth/SignupForm';

export default function SignupPage() {
  return <AuthShell title="Create a project"><SignupForm /></AuthShell>;
}

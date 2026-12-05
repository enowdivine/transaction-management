import { Link } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { PANEL_CLASS } from '../components/ui/surfaces';
import { SearchIcon } from '../components/ui/icons';

export function NotFoundPage() {
  return (
    // Centred in a narrow measure rather than stretched across the page: there
    // is nothing here to use the width for, and a full width card holding one
    // sentence reads as a layout bug.
    <div className={`${PANEL_CLASS} mx-auto mt-10 max-w-2xl`}>
      <EmptyState
        icon={SearchIcon}
        title="Page not found"
        description="That route does not exist in this application."
        action={
          <Link to="/">
            <Button variant="secondary">Back to transactions</Button>
          </Link>
        }
      />
    </div>
  );
}

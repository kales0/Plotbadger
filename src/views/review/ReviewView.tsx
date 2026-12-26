import { setQuery, useRoute } from '../../lib/router.ts';
import { useCollection, useBadger } from '../../lib/store.ts';
import { Tabs, ViewHeader } from '../../ui/index.ts';
import { ChangesTab } from './ChangesTab.tsx';
import { requestState } from './AskAgent.tsx';
import { RequestsTab } from './RequestsTab.tsx';
import './ReviewView.css';

type Tab = 'changes' | 'requests';

export default function ReviewView() {
  const tab: Tab = useRoute().query.tab === 'requests' ? 'requests' : 'changes';
  const changes = useBadger((s) => Object.keys(s.review).length);
  const waiting = useCollection('requests', { allBranches: true }).filter((e) => ['open', 'in-progress'].includes(requestState(e))).length;
  return (
    <div className="view rv-view">
      <ViewHeader title="Review" icon="Inbox" hue="butter">
        <Tabs<Tab>
          label="Review" value={tab} onChange={(t) => setQuery({ tab: t === 'changes' ? null : t })}
          options={[{ value: 'changes', label: 'Changes to review', count: changes || undefined, hue: 'butter' }, { value: 'requests', label: 'Requests', count: waiting || undefined, hue: 'teal' }]}
        />
      </ViewHeader>
      {tab === 'changes' ? <ChangesTab /> : <RequestsTab />}
    </div>
  );
}

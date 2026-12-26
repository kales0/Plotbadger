import { setQuery, useRoute } from '../../lib/router.ts';
import { Tabs, ViewHeader } from '../../ui/index.ts';
import { EntryHistory } from './EntryHistory.tsx';
import { Feed } from './Feed.tsx';
import { Snapshots } from './Snapshots.tsx';
import './ActivityView.css';

type Tab = 'feed' | 'snapshots' | 'history';

export default function ActivityView() {
  const { query } = useRoute();
  // A link that only names an entry means its history.
  const tab: Tab = query.tab === 'snapshots' || query.tab === 'history' || query.tab === 'feed' ? query.tab : query.id ? 'history' : 'feed';
  return (
    <div className="view av-view">
      <ViewHeader title="Activity" icon="Activity" hue="sky">
        <Tabs<Tab>
          label="Activity" value={tab} onChange={(t) => setQuery({ tab: t })}
          options={[{ value: 'feed', label: 'Feed' }, { value: 'snapshots', label: 'Snapshots' }, { value: 'history', label: 'Entry history' }]}
        />
      </ViewHeader>
      {tab === 'feed' ? <Feed /> : tab === 'snapshots' ? <Snapshots /> : <EntryHistory />}
    </div>
  );
}

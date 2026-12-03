import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryStorageAdapter } from '../src/db/storageAdapter';
import {
  buildGbpProfileRefNo,
  buildGoogleBusinessFinderLinks,
  formatGbpProfileNotes,
  normalizeDiscoveredLocations,
  parseGbpProfileNotes,
  parseGoogleBusinessUrl,
  sanitizeExternalHttpsUrl,
} from '../src/engineering/googleBusiness';
import { summarizeBusinessAndCashflow } from '../src/engineering/ecosystem';
import { WorkspaceService } from '../src/services/workspaceService';

test('sanitizeExternalHttpsUrl allows http/https and rejects javascript/data protocols', () => {
  assert.equal(sanitizeExternalHttpsUrl('https://business.google.com/locations'), 'https://business.google.com/locations');
  assert.equal(sanitizeExternalHttpsUrl('example.com/profile'), 'https://example.com/profile');
  assert.equal(sanitizeExternalHttpsUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalHttpsUrl(''), null);
});

test('buildGoogleBusinessFinderLinks encodes search & maps queries safely', () => {
  const links = buildGoogleBusinessFinderLinks(
    'Apex Structural Engineers',
    'Islamabad',
    'https://maps.google.com/?cid=12345'
  );
  assert.equal(links.gbpManagerUrl, 'https://business.google.com/locations');
  assert.match(links.googleSearchUrl, /Apex%20Structural%20Engineers%20Islamabad/);
  assert.match(links.googleMapsSearchUrl, /Apex%20Structural%20Engineers%20Islamabad/);
  assert.equal(links.directProfileUrl, 'https://maps.google.com/?cid=12345');
});

test('parseGoogleBusinessUrl extracts name, place_id, and cid from Maps URLs', () => {
  const parsedMaps = parseGoogleBusinessUrl(
    'https://www.google.com/maps/place/Highland+Survey+Consultants/@34.01,71.52,15z?cid=998877'
  );
  assert.equal(parsedMaps.valid, true);
  assert.equal(parsedMaps.extractedName, 'Highland Survey Consultants');
  assert.equal(parsedMaps.cid, '998877');

  const parsedPlace = parseGoogleBusinessUrl(
    'https://www.google.com/maps/search/?api=1&query=Khan+Engineering&query_place_id=ChIJ12345'
  );
  assert.equal(parsedPlace.valid, true);
  assert.equal(parsedPlace.extractedName, 'Khan Engineering');
  assert.equal(parsedPlace.placeId, 'ChIJ12345');

  const unsafe = parseGoogleBusinessUrl('javascript:void(0)');
  assert.equal(unsafe.valid, false);
});

test('formatGbpProfileNotes & parseGbpProfileNotes round-trip profile metadata within 500 chars', () => {
  const packed = formatGbpProfileNotes({
    category: 'Civil Engineer',
    phone: '+92-300-5551212',
    website: 'https://apex-civil.example.com',
    profileUrl: 'https://maps.google.com/?cid=777',
    locationResourceName: 'accounts/1/locations/2',
    source: 'oauth-api',
  });
  assert.ok(packed.length <= 500);
  const unpacked = parseGbpProfileNotes(packed);
  assert.equal(unpacked.category, 'Civil Engineer');
  assert.equal(unpacked.phone, '+92-300-5551212');
  assert.equal(unpacked.website, 'https://apex-civil.example.com/');
  assert.equal(unpacked.profileUrl, 'https://maps.google.com/?cid=777');
  assert.equal(unpacked.locationResourceName, 'accounts/1/locations/2');
  assert.equal(unpacked.source, 'oauth-api');
});

test('normalizeDiscoveredLocations flattens Google Business API accounts and locations', () => {
  const list = normalizeDiscoveredLocations(
    [{ name: 'accounts/100', accountName: 'Studio Org' }],
    {
      'accounts/100': [
        {
          name: 'accounts/100/locations/200',
          title: 'North Ridge Civil Consultancy',
          websiteUri: 'https://northridge.example.com',
          phoneNumbers: { primaryPhone: '+1-555-0199' },
          categories: { primaryCategory: { displayName: 'Civil Engineering Company' } },
          storefrontAddress: {
            addressLines: ['Suite 4B'],
            locality: 'Lahore',
            regionCode: 'PK',
          },
          metadata: {
            mapsUri: 'https://maps.google.com/?cid=200',
          },
        },
      ],
    }
  );
  assert.equal(list.length, 1);
  assert.equal(list[0].title, 'North Ridge Civil Consultancy');
  assert.equal(list[0].address, 'Suite 4B, Lahore, PK');
  assert.equal(list[0].category, 'Civil Engineering Company');
  assert.equal(list[0].mapsUri, 'https://maps.google.com/?cid=200');
});

test('GBP_PROFILE persists via WorkspaceService and keeps financial totals isolated', async () => {
  const db = new InMemoryStorageAdapter();
  const svc = new WorkspaceService(db);
  await svc.initialize();
  const snap = await svc.getSnapshot();
  const actor = snap.users[0];

  const profile = await svc.createBusinessEntry(actor, {
    refNo: buildGbpProfileRefNo('Salih Civil Associates', 1),
    kind: 'GBP_PROFILE',
    title: 'Salih Civil Associates',
    counterparty: 'Peshawar, PK',
    amount: 0,
    status: 'Ready',
    notes: formatGbpProfileNotes({
      category: 'Structural Engineering',
      profileUrl: 'https://maps.google.com/?cid=555',
      source: 'manual-link',
    }),
  });

  assert.equal(profile.kind, 'GBP_PROFILE');
  assert.equal(profile.title, 'Salih Civil Associates');

  const before = summarizeBusinessAndCashflow(snap.businessEntries);
  const afterSnap = await svc.getSnapshot();
  const after = summarizeBusinessAndCashflow(afterSnap.businessEntries);
  assert.equal(after.clientCount, before.clientCount);
  assert.equal(after.totalInvoiced, before.totalInvoiced);
  assert.equal(after.gbpReadyCount, before.gbpReadyCount);
});

const HELPLINE_RECORDS = [
  {
    id: 'national-emergency-112',
    name: 'National Emergency Response Support System (ERSS)',
    number: '112',
    category: 'All-in-One Emergency',
    description: 'Single unified 24x7 emergency number for Police, Fire, and Ambulance across all States and Union Territories in India.',
    timing: '24 Hours / 7 Days',
    tollFree: true,
    badgeColor: '#ef4444'
  },
  {
    id: 'cybercrime-1930',
    name: 'National Cybercrime Financial Fraud Helpline',
    number: '1930',
    category: 'Cyber & Financial Fraud',
    description: 'Citizen Financial Cyber Fraud Reporting System to instantly freeze unauthorized bank and UPI transactions within golden hours.',
    timing: '24 Hours / 7 Days',
    tollFree: true,
    badgeColor: '#8b5cf6'
  },
  {
    id: 'women-distress-1091',
    name: 'Women in Distress Helpline',
    number: '1091',
    category: 'Women Safety',
    description: 'National Commission for Women round-the-clock emergency assistance, domestic violence reporting, and police dispatch.',
    timing: '24 Hours / 7 Days',
    tollFree: true,
    badgeColor: '#ec4899'
  },
  {
    id: 'women-helpline-181',
    name: 'Women Helpline (Domestic Violence & Abuse)',
    number: '181',
    category: 'Women Safety',
    description: 'Toll-free 24-hour telecom service providing integrated support, rescue, medical aid, and counseling to women affected by violence.',
    timing: '24 Hours / 7 Days',
    tollFree: true,
    badgeColor: '#ec4899'
  },
  {
    id: 'childline-1098',
    name: 'CHILDLINE India (Child Abuse & Protection)',
    number: '1098',
    category: 'Child Welfare',
    description: 'Emergency rescue and support service for children in need of care, protection from abuse, or missing child tracing.',
    timing: '24 Hours / 7 Days',
    tollFree: true,
    badgeColor: '#f59e0b'
  },
  {
    id: 'medical-ambulance-108',
    name: 'Emergency Medical & Ambulance Service',
    number: '108',
    category: 'Medical & Health',
    description: 'Free emergency ambulance dispatch, accident trauma response, and critical medical transport.',
    timing: '24 Hours / 7 Days',
    tollFree: true,
    badgeColor: '#10b981'
  },
  {
    id: 'senior-citizens-14567',
    name: 'Elder Line (National Helpline for Senior Citizens)',
    number: '14567',
    category: 'Senior Citizens',
    description: 'Support against elder abuse, rescue of abandoned seniors, emotional support, and legal guidance under Ministry of Social Justice.',
    timing: '8:00 AM - 8:00 PM',
    tollFree: true,
    badgeColor: '#3b82f6'
  },
  {
    id: 'disaster-management-1070',
    name: 'National Disaster Management Authority (NDMA)',
    number: '1070',
    category: 'Disaster Relief',
    description: 'Central control room for flood, cyclone, earthquake, and extreme weather disaster relief and rescue coordination.',
    timing: '24 Hours / 7 Days',
    tollFree: true,
    badgeColor: '#f97316'
  },
  {
    id: 'mental-health-kiran',
    name: 'KIRAN Mental Health Rehabilitation Helpline',
    number: '1800-599-0019',
    category: 'Mental Health',
    description: 'Toll-free 24x7 psychological first-aid, crisis intervention, distress management, and suicide prevention counseling in 13 languages.',
    timing: '24 Hours / 7 Days',
    tollFree: true,
    badgeColor: '#06b6d4'
  },
  {
    id: 'anti-corruption-1064',
    name: 'Anti-Corruption Bureau (Bribe Reporting)',
    number: '1064',
    category: 'Anti-Corruption',
    description: 'Toll-free vigilance line to report government officers demanding bribes or illegal gratification for public services.',
    timing: '10:00 AM - 6:00 PM',
    tollFree: true,
    badgeColor: '#6366f1'
  }
];

export const EMERGENCY_HELPLINES = HELPLINE_RECORDS.map((helpline) => ({
  ...helpline,
  sourceUrl: null,
  sourceLabel: 'No official source recorded',
  lastVerifiedAt: null,
  verificationStatus: 'needs-review'
}));

export const HELPLINE_CATEGORIES = [
  'All',
  'All-in-One Emergency',
  'Women Safety',
  'Child Welfare',
  'Cyber & Financial Fraud',
  'Medical & Health',
  'Senior Citizens',
  'Disaster Relief',
  'Mental Health'
];

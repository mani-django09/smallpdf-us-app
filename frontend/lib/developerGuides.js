export const guides = {
  start: { title: 'Getting started', sections: ['quickstart', 'authentication', 'base-url', 'integration'] },
  reference: { title: 'API reference', sections: ['endpoints'] },
  automation: { title: 'Automation', sections: ['workflows', 'async', 'batches'] },
  libraries: { title: 'SDKs & integrations', sections: ['sdks', 'integrations'] },
  usage: { title: 'Billing, limits & errors', sections: ['billing', 'quota', 'errors'] },
  changelog: { title: 'Changelog', sections: ['changelog'] },
}

export function guideLink(section) {
  const slug = Object.keys(guides).find(key => guides[key].sections.includes(section))
  return '/developers/docs/' + (slug || 'reference') + '/#' + section
}

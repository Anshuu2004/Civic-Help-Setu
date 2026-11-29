export class PlainLanguageServiceDescriptionService {
  constructor() {
    this.descriptions = new Map();
    this._initializeCatalog();
  }

  _initializeCatalog() {
    this.descriptions.set('srv-encumbrance', {
      serviceId: 'srv-encumbrance',
      title: 'Encumbrance Certificate (Non-Encumbrance)',
      statutoryLegalDescription: 'A certificate issued under Section 57 of the Registration Act, 1908 verifying nil encumbrances, registered charges, or adverse mortgage claims upon designated immovable property.',
      plainLanguageDescription: 'A government document proving that your house or land has no unpaid home loans, bank mortgages, or legal disputes registered against it.',
      keyTakeawayForCitizen: 'Get this paper before buying a property or applying for a home loan to make sure the seller truly owns it with clean title.',
      readingDifficultyLevel: 'Simplified (Grade 6 Reading Level)'
    });

    this.descriptions.set('srv-mutation', {
      serviceId: 'srv-mutation',
      title: 'Property Mutation (Dakhil Kharij)',
      statutoryLegalDescription: 'The transfer or recorded substitution of title ownership in the municipal fiscal register of local land revenue administration pursuant to registered conveyance.',
      plainLanguageDescription: 'Updating the municipal property tax records to officially show your name as the new owner after buying property.',
      keyTakeawayForCitizen: 'Buying a property alone does not automatically update government tax bills. You must complete mutation to receive property tax notices in your own name.',
      readingDifficultyLevel: 'Simplified (Grade 6 Reading Level)'
    });
  }

  getDescription(serviceId, mode = 'plain') {
    const item = this.descriptions.get(serviceId);
    if (!item) {
      return {
        serviceId,
        content: 'Service description available in official gazette guidelines.',
        mode
      };
    }

    return {
      serviceId: item.serviceId,
      title: item.title,
      mode,
      content: mode === 'plain' ? item.plainLanguageDescription : item.statutoryLegalDescription,
      keyTakeaway: item.keyTakeawayForCitizen,
      readingLevel: item.readingDifficultyLevel
    };
  }
}

import type {
    Food,
    FoodInheritField,
    FoodSimple,
    FoodShopping,
    GenericModelReference,
    Group,
    Household,
    Ingredient,
    InviteLink,
    Keyword,
    KeywordLabel,
    MealPlan,
    MealType,
    Recipe,
    RecipeBook,
    RecipeBookEntry,
    RecipeOverview,
    ServerSettings,
    ShoppingListEntry,
    ShoppingListRecipe,
    Space,
    Step,
    Supermarket,
    SupermarketCategory,
    Unit,
    User,
    UserFileView,
    UserPreference,
    UserSpace,
} from '@/openapi'

export function makeUser(overrides: Partial<User> = {}): User {
    return {
        id: 1,
        username: 'testuser',
        firstName: '',
        lastName: '',
        displayName: 'testuser',
        isStaff: false,
        isSuperuser: false,
        isActive: true,
        ...overrides,
    }
}

export function makeGroup(overrides: Partial<Group> = {}): Group {
    return {
        id: 1,
        name: 'user',
        ...overrides,
    }
}

export function makeHousehold(overrides: Partial<Household> = {}): Household {
    return {
        id: 1,
        name: 'Default',
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        ...overrides,
    }
}

export function makeUnit(overrides: Partial<Unit> = {}): Unit {
    return {
        id: 1,
        name: 'g',
        pluralName: 'g',
        description: '',
        baseUnit: '',
        openDataSlug: '',
        numrecipe: 0,
        ...overrides,
    }
}

export function makeSupermarketCategory(overrides: Partial<SupermarketCategory> = {}): SupermarketCategory {
    return {
        id: 1,
        name: 'Produce',
        description: '',
        openDataSlug: '',
        ...overrides,
    }
}

export function makeKeywordLabel(overrides: Partial<KeywordLabel> = {}): KeywordLabel {
    return {
        id: 1,
        label: 'test-keyword',
        ...overrides,
    }
}

export function makeKeyword(overrides: Partial<Keyword> = {}): Keyword {
    return {
        id: 1,
        name: 'Test Keyword',
        label: 'Test Keyword',
        description: '',
        parent: 0,
        numchild: 0,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        fullName: 'Test Keyword',
        numrecipe: 0,
        ...overrides,
    }
}

export function makeFoodInheritField(overrides: Partial<FoodInheritField> = {}): FoodInheritField {
    return {
        id: 1,
        name: 'Supermarket Category',
        field: 'supermarket_category',
        ...overrides,
    }
}

export function makeGenericModelReference(overrides: Partial<GenericModelReference> = {}): GenericModelReference {
    return {
        id: 1,
        model: 'Food',
        name: 'Test',
        ...overrides,
    }
}

export function makeUserFileView(overrides: Partial<UserFileView> = {}): UserFileView {
    return {
        id: 1,
        name: 'test.jpg',
        fileDownload: '/media/test.jpg',
        preview: '/media/test_preview.jpg',
        fileSizeKb: 100,
        cropData: null,
        createdBy: makeUser(),
        createdAt: new Date('2026-01-01'),
        ...overrides,
    }
}

export function makeFoodSimple(overrides: Partial<FoodSimple> = {}): FoodSimple {
    return {
        id: 1,
        name: 'Test Food',
        pluralName: '',
        ...overrides,
    }
}

export function makeFood(overrides: Partial<Food> = {}): Food {
    return {
        id: 1,
        name: 'Test Food',
        pluralName: '',
        description: '',
        shopping: '',
        recipe: undefined,
        url: '',
        properties: [],
        propertiesFoodAmount: undefined,
        propertiesFoodUnit: undefined,
        fdcId: undefined,
        foodOnhand: false,
        supermarketCategory: undefined,
        parent: 0,
        numchild: 0,
        inheritFields: [],
        fullName: 'Test Food',
        ignoreShopping: false,
        substitute: [],
        substituteSiblings: false,
        substituteChildren: false,
        substituteOnhand: false,
        availableSubstitutes: [],
        childInheritFields: [],
        openDataSlug: '',
        shoppingLists: [],
        numrecipe: 0,
        inInventory: '',
        earliestExpiry: null,
        substituteInventory: false,
        matchedFilter: false,
        ...overrides,
    }
}

export function makeFoodShopping(overrides: Partial<FoodShopping> = {}): FoodShopping {
    return {
        id: 1,
        name: 'Test Food',
        pluralName: '',
        supermarketCategory: makeSupermarketCategory(),
        shoppingLists: [],
        inInventory: null,
        earliestExpiry: null,
        foodImage: null,
        substituteOnhand: false,
        ...overrides,
    }
}

export function makeIngredient(overrides: Partial<Ingredient> = {}): Ingredient {
    return {
        id: 1,
        food: makeFood(),
        unit: makeUnit(),
        amount: 1,
        conversions: [],
        note: '',
        order: 0,
        isHeader: false,
        noAmount: false,
        originalText: '',
        usedInRecipes: [],
        checked: false,
        ...overrides,
    }
}

export function makeStep(overrides: Partial<Step> = {}): Step {
    return {
        id: 1,
        name: '',
        instruction: '',
        ingredients: [],
        instructionsMarkdown: '',
        time: 0,
        order: 0,
        showAsHeader: false,
        file: undefined,
        stepRecipe: undefined,
        stepRecipeData: null,
        ...overrides,
    }
}

export function makeMealType(overrides: Partial<MealType> = {}): MealType {
    return {
        id: 1,
        name: 'Dinner',
        order: 0,
        time: '18:00',
        color: '',
        createdBy: 1,
        ...overrides,
    }
}

export function makeRecipeOverview(overrides: Partial<RecipeOverview> = {}): RecipeOverview {
    return {
        id: 1,
        name: 'Test Recipe',
        description: '',
        image: null,
        keywords: [],
        workingTime: 0,
        waitingTime: 0,
        createdBy: makeUser(),
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        internal: true,
        servings: 4,
        servingsText: '',
        rating: null,
        lastCooked: null,
        _new: false,
        makenow: null,
        imageCropData: null,
        ...overrides,
    }
}

export function makeRecipe(overrides: Partial<Recipe> = {}): Recipe {
    return {
        id: 1,
        name: 'Test Recipe',
        description: '',
        image: null,
        keywords: [],
        steps: [],
        workingTime: 0,
        waitingTime: 0,
        createdBy: makeUser(),
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        sourceUrl: '',
        internal: true,
        showIngredientOverview: true,
        nutrition: undefined,
        properties: [],
        foodProperties: null,
        servings: 4,
        filePath: '',
        servingsText: '',
        diameter: undefined,
        diameterText: '',
        rating: null,
        lastCooked: null,
        shared: [],
        imageCropData: null,
        images: [],
        ...overrides,
    }
}

export function makeRecipeBook(overrides: Partial<RecipeBook> = {}): RecipeBook {
    return {
        id: 1,
        name: 'Test Book',
        description: '',
        shared: [],
        createdBy: makeUser(),
        filter: undefined,
        order: 0,
        ...overrides,
    }
}

export function makeRecipeBookEntry(overrides: Partial<RecipeBookEntry> = {}): RecipeBookEntry {
    return {
        id: 1,
        book: 1,
        bookContent: makeRecipeBook(),
        recipe: 1,
        recipeContent: makeRecipeOverview(),
        ...overrides,
    }
}

export function makeMealPlan(overrides: Partial<MealPlan> = {}): MealPlan {
    return {
        id: 1,
        title: '',
        recipe: makeRecipeOverview(),
        servings: 4,
        note: '',
        noteMarkdown: '',
        fromDate: new Date('2026-03-22'),
        toDate: undefined,
        mealType: makeMealType(),
        createdBy: 1,
        recipeName: 'Test Recipe',
        mealTypeName: 'Dinner',
        shopping: false,
        ...overrides,
    }
}

export function makeShoppingListRecipe(overrides: Partial<ShoppingListRecipe> = {}): ShoppingListRecipe {
    return {
        id: 1,
        name: 'Test Recipe',
        recipe: 1,
        recipeData: makeRecipeOverview(),
        mealPlanData: makeMealPlan(),
        mealplan: undefined,
        servings: 4,
        createdBy: makeUser(),
        ...overrides,
    }
}

export function makeShoppingListEntry(overrides: Partial<ShoppingListEntry> = {}): ShoppingListEntry {
    return {
        id: 1,
        listRecipe: undefined,
        shoppingLists: [],
        food: makeFoodShopping(),
        unit: makeUnit(),
        amount: 1,
        order: 0,
        checked: false,
        ingredient: undefined,
        listRecipeData: makeShoppingListRecipe(),
        createdBy: makeUser(),
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        ...overrides,
    }
}

export function makeInviteLink(overrides: Partial<InviteLink> = {}): InviteLink {
    return {
        id: 1,
        uuid: 'test-uuid-1234',
        email: '',
        group: makeGroup(),
        household: makeHousehold(),
        validUntil: undefined,
        usedBy: null,
        reusable: false,
        internalNote: '',
        createdBy: 1,
        createdAt: new Date('2026-01-01'),
        emailSent: false,
        ...overrides,
    }
}

export function makeUserSpace(overrides: Partial<UserSpace> = {}): UserSpace {
    return {
        id: 1,
        user: makeUser(),
        space: 1,
        groups: [makeGroup()],
        household: makeHousehold(),
        active: true,
        internalNote: '',
        inviteLink: null,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        ...overrides,
    }
}

export function makeSpace(overrides: Partial<Space> = {}): Space {
    return {
        id: 1,
        name: 'Test Space',
        createdBy: makeUser(),
        createdAt: new Date('2026-01-01'),
        message: '',
        maxRecipes: 0,
        maxFileStorageMb: 0,
        maxUsers: 0,
        allowSharing: true,
        demo: false,
        foodInherit: [],
        userCount: 1,
        recipeCount: 0,
        fileSizeMb: 0,
        aiMonthlyCreditsUsed: 0,
        ...overrides,
    }
}

export function makeUserPreference(overrides: Partial<UserPreference> = {}): UserPreference {
    return {
        user: makeUser(),
        theme: undefined,
        navBgColor: '',
        navShowLogo: true,
        defaultUnit: 'g',
        useFractions: false,
        navSticky: true,
        ingredientDecimals: 2,
        comments: true,
        shoppingAutoSync: 5,
        mealplanAutoaddShopping: false,
        foodInheritDefault: makeFoodInheritField(),
        foodChildrenExist: false,
        defaultDelay: 4,
        mealplanAutoincludeRelated: true,
        shoppingRecentDays: 7,
        csvDelim: ',',
        csvPrefix: '',
        ...overrides,
    }
}

export function makeServerSettings(overrides: Partial<ServerSettings> = {}): ServerSettings {
    return {
        shoppingMinAutosyncInterval: '5',
        disableExternalConnectors: false,
        termsUrl: '',
        privacyUrl: '',
        imprintUrl: '',
        hosted: false,
        debug: false,
        version: '1.0.0',
        unauthenticatedThemeFromSpace: 0,
        forceThemeFromSpace: 0,
        ...overrides,
    }
}

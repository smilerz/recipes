/**
 * AUTO-GENERATED test factories from OpenAPI schema.
 * Do not edit manually — regenerate with:
 *   python vue3/scripts/generate-test-factories.py
 *
 * Only what a test imports (and the nested factories those call) is written.
 *
 * Up to three variants per model:
 *   make*()         — happy path defaults for all fields
 *   makeMinimal*()  — only required fields
 *   makeEdgeCase*() — nulls, empty arrays, zeros
 */

import type {
    CookLog,
    Food,
    FoodShopping,
    Ingredient,
    Keyword,
    MealPlan,
    MealType,
    Recipe,
    RecipeBook,
    RecipeOverview,
    ShoppingListEntry,
    ShoppingListRecipe,
    Space,
    Step,
    Supermarket,
    Unit,
    UserPreference
} from '@/openapi'

// Forward declarations to handle circular references
// Each factory uses lazy calls to nested factories

export function makeMinimalCookLog(overrides: Partial<CookLog> = {}): CookLog {
    return {
        id: 1,
        recipe: 0,
        recipeName: 'Test recipe_name',
        createdBy: undefined as any,
        updatedAt: new Date('2026-01-01T00:00:00Z'),
        ...overrides,
    } as CookLog
}

export function makeEdgeCaseCookLog(overrides: Partial<CookLog> = {}): CookLog {
    return {
        id: 0,
        recipe: 0,
        recipeName: '',
        servings: null,
        rating: null,
        comment: null,
        createdBy: undefined as any,
        createdAt: new Date(0),
        updatedAt: new Date(0),
        ...overrides,
    } as CookLog
}

export function makeMinimalFood(overrides: Partial<Food> = {}): Food {
    return {
        id: 1,
        name: 'Test name',
        shopping: '',
        parent: 0,
        numchild: 0,
        numrecipe: 0,
        fullName: 'Test full_name',
        substituteOnhand: false,
        availableSubstitutes: [],
        inInventory: '',
        earliestExpiry: new Date('2026-01-01T00:00:00Z'),
        substituteInventory: false,
        matchedFilter: false,
        ...overrides,
    } as Food
}

export function makeEdgeCaseFood(overrides: Partial<Food> = {}): Food {
    return {
        id: 0,
        name: '',
        pluralName: null,
        description: '',
        shopping: '',
        recipe: null,
        url: null,
        properties: null,
        propertiesFoodAmount: 0,
        propertiesFoodUnit: null,
        fdcId: null,
        foodOnhand: null,
        supermarketCategory: null,
        foodImage: null,
        parent: 0,
        numchild: 0,
        numrecipe: 0,
        inheritFields: null,
        fullName: '',
        ignoreShopping: false,
        substitute: null,
        substituteSiblings: false,
        substituteChildren: false,
        substituteOnhand: false,
        availableSubstitutes: [],
        childInheritFields: null,
        openDataSlug: null,
        shoppingLists: [],
        inInventory: '',
        earliestExpiry: null,
        substituteInventory: false,
        matchedFilter: false,
        preferredUnit: null,
        preferredShoppingUnit: null,
        shelfLifeDays: null,
        shelfLifeDaysFrozen: null,
        shelfLifeDaysOpened: null,
        shoppingAmount: null,
        ...overrides,
    } as Food
}

export function makeMinimalFoodShopping(overrides: Partial<FoodShopping> = {}): FoodShopping {
    return {
        id: 1,
        name: 'Test name',
        supermarketCategory: undefined as any,
        shoppingLists: [],
        inInventory: '',
        earliestExpiry: new Date('2026-01-01T00:00:00Z'),
        foodImage: undefined as any,
        substituteOnhand: false,
        ...overrides,
    } as FoodShopping
}

export function makeEdgeCaseFoodShopping(overrides: Partial<FoodShopping> = {}): FoodShopping {
    return {
        id: 0,
        name: '',
        pluralName: null,
        supermarketCategory: undefined as any,
        shoppingLists: [],
        inInventory: null,
        earliestExpiry: null,
        shoppingAmount: null,
        shelfLifeDays: null,
        preferredShoppingUnit: null,
        foodImage: null,
        substituteOnhand: false,
        ...overrides,
    } as FoodShopping
}

export function makeMinimalIngredient(overrides: Partial<Ingredient> = {}): Ingredient {
    return {
        id: 1,
        food: undefined as any,
        unit: undefined as any,
        amount: 1,
        conversions: [],
        usedInRecipes: [],
        checked: false,
        ...overrides,
    } as Ingredient
}

export function makeEdgeCaseIngredient(overrides: Partial<Ingredient> = {}): Ingredient {
    return {
        id: 0,
        food: null,
        unit: null,
        amount: 0,
        conversions: [],
        note: null,
        order: 0,
        isHeader: false,
        noAmount: false,
        originalText: null,
        usedInRecipes: [],
        checked: false,
        ...overrides,
    } as Ingredient
}

export function makeMinimalKeyword(overrides: Partial<Keyword> = {}): Keyword {
    return {
        id: 1,
        name: 'Test name',
        label: '',
        parent: 0,
        numchild: 0,
        numrecipe: 0,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
        fullName: 'Test full_name',
        ...overrides,
    } as Keyword
}

export function makeEdgeCaseKeyword(overrides: Partial<Keyword> = {}): Keyword {
    return {
        id: 0,
        name: '',
        label: '',
        description: '',
        parent: 0,
        numchild: 0,
        numrecipe: 0,
        createdAt: new Date(0),
        updatedAt: new Date(0),
        fullName: '',
        ...overrides,
    } as Keyword
}

export function makeMinimalMealPlan(overrides: Partial<MealPlan> = {}): MealPlan {
    return {
        id: 1,
        servings: 0,
        noteMarkdown: '',
        fromDate: new Date('2026-01-01T00:00:00Z'),
        mealType: undefined as any,
        createdBy: 0,
        recipeName: 'Test recipe_name',
        mealTypeName: 'Test meal_type_name',
        shopping: false,
        ...overrides,
    } as MealPlan
}

export function makeEdgeCaseMealPlan(overrides: Partial<MealPlan> = {}): MealPlan {
    return {
        id: 0,
        title: '',
        recipe: null,
        servings: 0,
        note: '',
        noteMarkdown: '',
        fromDate: new Date(0),
        toDate: new Date(0),
        mealType: makeMinimalMealType(),
        createdBy: 0,
        recipeName: '',
        mealTypeName: '',
        shopping: false,
        ...overrides,
    } as MealPlan
}

export function makeMinimalMealType(overrides: Partial<MealType> = {}): MealType {
    return {
        id: 1,
        name: 'Test name',
        createdBy: 0,
        ...overrides,
    } as MealType
}

export function makeMinimalRecipe(overrides: Partial<Recipe> = {}): Recipe {
    return {
        id: 1,
        name: 'Test name',
        image: '',
        imageCropData: undefined as any,
        images: [],
        steps: [],
        createdBy: undefined as any,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
        foodProperties: undefined as any,
        filePath: '',
        rating: 0,
        lastCooked: new Date('2026-01-01T00:00:00Z'),
        ...overrides,
    } as Recipe
}

export function makeEdgeCaseRecipe(overrides: Partial<Recipe> = {}): Recipe {
    return {
        id: 0,
        name: '',
        description: null,
        image: null,
        imageCropData: null,
        images: [],
        keywords: [],
        steps: [],
        workingTime: 0,
        waitingTime: 0,
        createdBy: undefined as any,
        createdAt: new Date(0),
        updatedAt: new Date(0),
        sourceUrl: null,
        internal: false,
        showIngredientOverview: false,
        nutrition: null,
        properties: [],
        foodProperties: undefined as any,
        servings: 0,
        filePath: '',
        servingsText: '',
        diameter: 0,
        diameterText: '',
        rating: null,
        lastCooked: null,
        private: false,
        shared: [],
        ...overrides,
    } as Recipe
}

export function makeMinimalRecipeBook(overrides: Partial<RecipeBook> = {}): RecipeBook {
    return {
        id: 1,
        name: 'Test name',
        shared: [],
        createdBy: undefined as any,
        ...overrides,
    } as RecipeBook
}

export function makeEdgeCaseRecipeBook(overrides: Partial<RecipeBook> = {}): RecipeBook {
    return {
        id: 0,
        name: '',
        description: '',
        image: null,
        shared: [],
        createdBy: undefined as any,
        filter: null,
        order: 0,
        ...overrides,
    } as RecipeBook
}

export function makeMinimalRecipeOverview(overrides: Partial<RecipeOverview> = {}): RecipeOverview {
    return {
        id: 1,
        name: 'Test name',
        image: '',
        imageCropData: undefined as any,
        keywords: [],
        workingTime: 0,
        waitingTime: 0,
        createdBy: undefined as any,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
        internal: false,
        servings: 0,
        servingsText: '',
        rating: 0,
        lastCooked: new Date('2026-01-01T00:00:00Z'),
        new: false,
        makenow: false,
        ...overrides,
    } as RecipeOverview
}

export function makeEdgeCaseRecipeOverview(overrides: Partial<RecipeOverview> = {}): RecipeOverview {
    return {
        id: 0,
        name: '',
        description: null,
        image: null,
        imageCropData: null,
        keywords: [],
        workingTime: 0,
        waitingTime: 0,
        createdBy: undefined as any,
        createdAt: new Date(0),
        updatedAt: new Date(0),
        internal: false,
        private: false,
        servings: 0,
        servingsText: '',
        rating: null,
        lastCooked: null,
        new: false,
        makenow: null,
        ...overrides,
    } as RecipeOverview
}

export function makeMinimalShoppingListEntry(overrides: Partial<ShoppingListEntry> = {}): ShoppingListEntry {
    return {
        id: 1,
        food: undefined as any,
        amount: 1,
        listRecipeData: undefined as any,
        createdBy: undefined as any,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
        ...overrides,
    } as ShoppingListEntry
}

export function makeEdgeCaseShoppingListEntry(overrides: Partial<ShoppingListEntry> = {}): ShoppingListEntry {
    return {
        id: 0,
        listRecipe: null,
        shoppingLists: [],
        food: makeMinimalFoodShopping(),
        unit: null,
        amount: 0,
        order: 0,
        checked: false,
        ingredient: null,
        listRecipeData: undefined as any,
        createdBy: undefined as any,
        createdAt: new Date(0),
        updatedAt: new Date(0),
        completedAt: null,
        delayUntil: null,
        mealplanId: 0,
        ...overrides,
    } as ShoppingListEntry
}

export function makeMinimalShoppingListRecipe(overrides: Partial<ShoppingListRecipe> = {}): ShoppingListRecipe {
    return {
        id: 1,
        recipeData: undefined as any,
        mealPlanData: undefined as any,
        servings: 0,
        createdBy: undefined as any,
        ...overrides,
    } as ShoppingListRecipe
}

export function makeMinimalSpace(overrides: Partial<Space> = {}): Space {
    return {
        id: 1,
        createdBy: undefined as any,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        maxRecipes: 0,
        maxFileStorageMb: 0,
        maxUsers: 0,
        allowSharing: false,
        demo: false,
        userCount: 0,
        recipeCount: 0,
        fileSizeMb: 0,
        aiMonthlyCreditsUsed: 0,
        ...overrides,
    } as Space
}

export function makeMinimalStep(overrides: Partial<Step> = {}): Step {
    return {
        id: 1,
        ingredients: [],
        instructionsMarkdown: '',
        stepRecipeData: undefined as any,
        ...overrides,
    } as Step
}

export function makeEdgeCaseStep(overrides: Partial<Step> = {}): Step {
    return {
        id: 0,
        name: '',
        instruction: '',
        ingredients: [],
        instructionsMarkdown: '',
        time: 0,
        order: 0,
        showAsHeader: false,
        file: null,
        stepRecipe: null,
        stepRecipeData: undefined as any,
        stepRecipeScale: 0,
        showIngredientsTable: false,
        ...overrides,
    } as Step
}

export function makeMinimalSupermarket(overrides: Partial<Supermarket> = {}): Supermarket {
    return {
        id: 1,
        name: 'Test name',
        categoryToSupermarket: [],
        ...overrides,
    } as Supermarket
}

export function makeEdgeCaseSupermarket(overrides: Partial<Supermarket> = {}): Supermarket {
    return {
        id: 0,
        name: '',
        description: null,
        shoppingLists: [],
        categoryToSupermarket: [],
        openDataSlug: null,
        ...overrides,
    } as Supermarket
}

export function makeMinimalUnit(overrides: Partial<Unit> = {}): Unit {
    return {
        id: 1,
        name: 'Test name',
        numrecipe: 0,
        ...overrides,
    } as Unit
}

export function makeEdgeCaseUnit(overrides: Partial<Unit> = {}): Unit {
    return {
        id: 0,
        name: '',
        pluralName: null,
        description: null,
        baseUnit: null,
        numrecipe: 0,
        openDataSlug: null,
        ...overrides,
    } as Unit
}

export function makeMinimalUserPreference(overrides: Partial<UserPreference> = {}): UserPreference {
    return {
        user: undefined as any,
        foodInheritDefault: undefined as any,
        foodChildrenExist: false,
        ...overrides,
    } as UserPreference
}


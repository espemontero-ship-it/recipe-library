"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  CalendarPlus,
  Clock3,
  ExternalLink,
  Minus,
  Pencil,
  Plus,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { RecipeQuickActions } from "@/components/RecipeQuickActions";
import { useAuth } from "@/lib/auth";
import {
  loadPrivateRecipeNotes,
  savePersonalState,
  subscribeToPersonalState,
} from "@/lib/personalRecipeState";
import { getSupabaseRecipe, getSupabaseRecipes } from "@/lib/supabaseRecipes";
import {
  addRecipesToPlanning,
  getPlanning,
  getPlanningWeekOptions,
  getRecipeDefaultServings,
  getWeekStart,
  removePlanningItem,
  subscribeToPlanning,
  type PlanningItem,
} from "@/lib/planning";
import { regenerateShoppingWeekIfExists, scaleIngredientLine } from "@/lib/shoppingList";
import { ingredientDisplayLine } from "@/lib/ingredientParser";
import { metricIngredientDisplayLine } from "@/lib/measurementConversion";
import {
  formatRange,
  getRecipeIngredients,
  getRecipeSteps,
  Recipe,
} from "@/lib/recipeModel";
import styles from "./recipe.module.css";

function formatServings(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export default function RecipePage() {
  const params = useParams<{ id: string }>();
  const { user, isAdmin } = useAuth();
  const [recipe, setRecipe] = useState<Recipe | null | undefined>(undefined);
  const [privateNotesDraft, setPrivateNotesDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [recipePlanItems, setRecipePlanItems] = useState<PlanningItem[]>([]);
  const [planningWeek, setPlanningWeek] = useState(getWeekStart());
  const [planningBusy, setPlanningBusy] = useState(false);
  const [metricView, setMetricView] = useState(false);
  const [servings, setServings] = useState(1);

  useEffect(() => {
    let active = true;
    setRecipe(undefined);

    getSupabaseRecipe(params.id)
      .then((item) => {
        if (active) setRecipe(item);
      })
      .catch(() => {
        if (active) setRecipe(null);
      });

    return () => {
      active = false;
    };
  }, [params.id]);

  useEffect(() => {
    if (recipe) setServings(getRecipeDefaultServings(recipe));
  }, [recipe?.id]);

  useEffect(() => {
    if (!recipe || !isAdmin) return;

    let active = true;
    loadPrivateRecipeNotes(recipe.id)
      .then((notes) => {
        if (!active) return;
        setPrivateNotesDraft(notes ?? "");
        setRecipe((current) =>
          current
            ? {
                ...current,
                personal: { ...current.personal, privateNotes: notes },
              }
            : current,
        );
      })
      .catch(() => {
        if (active) setSaveError("Could not load private notes.");
      });

    return () => {
      active = false;
    };
  }, [isAdmin, recipe?.id]);

  useEffect(() => {
    if (!user) {
      setRecipePlanItems([]);
      return;
    }

    let active = true;
    const refreshPlan = async () => {
      try {
        const items = await getPlanning();
        if (active) {
          setRecipePlanItems(items.filter((item) => item.recipeId === recipe?.id));
        }
      } catch {
        if (active) setRecipePlanItems([]);
      }
    };
    void refreshPlan();
    const unsubscribe = subscribeToPlanning(() => void refreshPlan());
    return () => {
      active = false;
      unsubscribe();
    };
  }, [recipe?.id, user]);

  useEffect(
    () =>
      subscribeToPersonalState(() => {
        getSupabaseRecipe(params.id)
          .then((item) => {
            if (item) {
              const merged = item;
              setRecipe((current) => ({
                ...merged,
                personal: {
                  ...merged.personal,
                  privateNotes: current?.personal.privateNotes ?? null,
                },
              }));
            }
          })
          .catch(() => undefined);
      }),
    [params.id],
  );

  async function updatePersonal(
    patch: Partial<Pick<Recipe["personal"], "privateNotes">>,
  ) {
    if (!recipe || !isAdmin || saving) return;

    setSaving(true);
    setSaveError("");

    try {
      const updated = await savePersonalState(recipe, patch);
      setRecipe(updated);
    } catch (reason) {
      setSaveError(
        reason instanceof Error ? reason.message : "Could not save the change.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function togglePlanning() {
    if (!recipe || planningBusy) return;
    const existingItem = recipePlanItems.find(
      (item) => item.weekStart === planningWeek,
    );
    setPlanningBusy(true);
    setSaveError("");
    try {
      if (existingItem) {
        await removePlanningItem(existingItem.id);
      } else {
        await addRecipesToPlanning([recipe], planningWeek);
      }
      const recipes = await getSupabaseRecipes();
      await regenerateShoppingWeekIfExists(recipes, planningWeek);
    } catch (reason) {
      setSaveError(
        reason instanceof Error ? reason.message : "Could not update planning.",
      );
    } finally {
      setPlanningBusy(false);
    }
  }

  if (recipe === undefined) {
    return <main className={styles.messagePage}>Loading recipe…</main>;
  }

  if (!recipe) {
    return (
      <main className={styles.messagePage}>
        <p className={styles.eyebrow}>Recipe not found</p>
        <h1>This recipe was not found in the database.</h1>
        <Link href="/browse">Return to the library</Link>
      </main>
    );
  }

  const ingredients = getRecipeIngredients(recipe);
  const steps = getRecipeSteps(recipe);
  const originalServings = getRecipeDefaultServings(recipe);
  const hasDetectedServings = Boolean(
    recipe.yield.servings || recipe.yield.servingsDisplay,
  );
  const servingsFactor = originalServings > 0 ? servings / originalServings : 1;
  const weekOptions = getPlanningWeekOptions();
  const isPlannedForSelectedWeek = recipePlanItems.some(
    (item) => item.weekStart === planningWeek,
  );
  const hasNutrition = [
    recipe.nutrition.calories.min,
    recipe.nutrition.proteinG.min,
    recipe.nutrition.carbohydratesG.min,
    recipe.nutrition.fatG.min,
    recipe.nutrition.fiberG.min,
  ].some((value) => value !== null);
  const macros = [
    recipe.nutrition.calories.min !== null
      ? `${formatRange(recipe.nutrition.calories)} kcal`
      : null,
    recipe.nutrition.proteinG.min !== null
      ? `${formatRange(recipe.nutrition.proteinG, "g")} protein`
      : null,
    recipe.nutrition.carbohydratesG.min !== null
      ? `${formatRange(recipe.nutrition.carbohydratesG, "g")} carbs`
      : null,
    recipe.nutrition.fatG.min !== null
      ? `${formatRange(recipe.nutrition.fatG, "g")} fat`
      : null,
    recipe.nutrition.fiberG.min !== null
      ? `${formatRange(recipe.nutrition.fiberG, "g")} fiber`
      : null,
  ].filter(Boolean);

  return (
    <main className={styles.page}>
      <Link href="/browse" className={styles.backLink}>
        <ArrowLeft aria-hidden="true" size={16} />
        Back to library
      </Link>

      <article>
        <header className={`${styles.hero} ${!recipe.media.heroImage ? styles.heroNoImage : ""}`}>
          {recipe.media.heroImage && (
            <div
              className={styles.heroImage}
              role="img"
              aria-label={recipe.title}
              style={{ backgroundImage: `url("${recipe.media.heroImage}")` }}
            />
          )}

          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>
              {[...recipe.classification.dish, ...recipe.classification.formats].length
                ? [...recipe.classification.dish, ...recipe.classification.formats].join(" · ")
                : "Recipe"}
            </p>

            <h1>{recipe.title}</h1>

            {(recipe.source.author || recipe.source.publication || recipe.source.type) && (
              <p className={styles.byline}>
                {recipe.source.author && (
                  <Link
                    className={styles.authorLink}
                    href={`/browse?q=${encodeURIComponent(recipe.source.author)}`}
                  >
                    {recipe.source.author}
                  </Link>
                )}
                {recipe.source.author && (recipe.source.publication || recipe.source.type) && <span aria-hidden="true">·</span>}
                {(recipe.source.publication || recipe.source.type) && (
                  <span>{recipe.source.publication || recipe.source.type}</span>
                )}
              </p>
            )}

            {recipe.source.originalUrl && (
              <a
                className={styles.sourceLink}
                href={recipe.source.originalUrl}
                rel="noreferrer"
                target="_blank"
              >
                View original recipe
                <ExternalLink aria-hidden="true" size={15} />
              </a>
            )}

            {recipe.summary && <p className={styles.description}>{recipe.summary}</p>}

            <div className={styles.metaRow}>
              {recipe.yield.timeDisplay && (
                <span><Clock3 aria-hidden="true" size={17} />{recipe.yield.timeDisplay}</span>
              )}
              {recipe.yield.servingsDisplay && (
                <span><Users aria-hidden="true" size={17} />{recipe.yield.servingsDisplay}</span>
              )}
              {recipe.classification.tags.includes("under 20 min") && (
                <span><Clock3 aria-hidden="true" size={17} />Under 20 min</span>
              )}
            </div>
          </div>
        </header>

        <section aria-label="Recipe actions" className={styles.actionStrip}>
          <RecipeQuickActions
            onChange={(updated) =>
              setRecipe({
                ...updated,
                personal: {
                  ...updated.personal,
                  privateNotes: recipe.personal.privateNotes,
                },
              })
            }
            recipe={recipe}
            variant="strip"
          />

          <span className={styles.stripSpacer} />

          {macros.length > 0 && (
            <p className={styles.macros}>{macros.join(" · ")}</p>
          )}

          {user && (
            <div className={styles.planningControl}>
              <button
                aria-pressed={isPlannedForSelectedWeek}
                className={styles.addWeekButton}
                disabled={planningBusy}
                onClick={() => void togglePlanning()}
                type="button"
              >
                <CalendarPlus aria-hidden="true" size={15} />
                {isPlannedForSelectedWeek ? "Remove from planning" : "Add to planning"}
              </button>
              <select
                aria-label="Week to plan"
                onChange={(event) => setPlanningWeek(event.target.value)}
                value={planningWeek}
              >
                {weekOptions.map((option) => (
                  <option key={option.weekStart} value={option.weekStart}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isAdmin && (
            <Link className={styles.editLink} href={`/recipes/${recipe.slug}/edit`}>
              <Pencil aria-hidden="true" size={14} />
              Edit recipe
            </Link>
          )}

          {saveError && <p className={styles.saveError}>{saveError}</p>}
        </section>

        <div className={styles.recipeBody}>
          <aside className={styles.ingredients}>
            <div className={styles.stickyInner}>
              <div className={styles.ingredientsHead}>
                <h2>Ingredients</h2>
                {ingredients.length > 0 && (
                  <button
                    className={styles.metricToggle}
                    onClick={() => setMetricView((current) => !current)}
                    type="button"
                  >
                    {metricView ? "Show original units" : "Convert to metric"}
                  </button>
                )}
              </div>

              {ingredients.length > 0 && (
                <div className={styles.servingsRow}>
                  <span>
                    For{" "}
                    <span className={styles.servingsControl}>
                      <button
                        aria-label="Reduce servings"
                        disabled={servings <= 0.5}
                        onClick={() =>
                          setServings((current) => Math.max(0.5, current - 0.5))
                        }
                        type="button"
                      >
                        <Minus aria-hidden="true" size={14} />
                      </button>
                      <input
                        aria-label="Servings"
                        min="0.5"
                        onChange={(event) => {
                          const parsed = Number(event.target.value);
                          if (Number.isFinite(parsed) && parsed > 0) setServings(parsed);
                        }}
                        step="0.5"
                        type="number"
                        value={servings}
                      />
                      <button
                        aria-label="Increase servings"
                        onClick={() => setServings((current) => current + 0.5)}
                        type="button"
                      >
                        <Plus aria-hidden="true" size={14} />
                      </button>
                    </span>{" "}
                    people
                  </span>
                  <small>
                    {hasDetectedServings
                      ? `Recipe originally serves ${formatServings(originalServings)}`
                      : "Not stated in the recipe · defaulted to 1"}
                  </small>
                </div>
              )}

              {ingredients.length ? (
                recipe.ingredientSections.map((section) => (
                  <section className={styles.ingredientSection} key={section.id}>
                    {section.title && <h3>{section.title}</h3>}
                    <ul>
                      {section.items.map((item) => {
                        const baseLine =
                          (metricView && metricIngredientDisplayLine(item)) ||
                          ingredientDisplayLine(item) ||
                          item.originalLine;
                        return (
                          <li key={item.id}>
                            <label>
                              <input type="checkbox" />
                              <span>{scaleIngredientLine(baseLine, servingsFactor)}</span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))
              ) : (
                <p>No ingredients provided.</p>
              )}
            </div>
          </aside>

          <section className={styles.method}>
            <h2>Method</h2>

            {steps.length ? (
              <ol className={styles.steps}>
                {steps.map((step, index) => (
                  <li key={step.id}>
                    <span className={styles.stepNumber}>{String(index + 1).padStart(2, "0")}</span>
                    <div>
                      {step.title && <h3>{step.title}</h3>}
                      <p>{step.body || "No instructions provided."}</p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p>No method provided.</p>
            )}

            {recipe.servingSuggestion && (
              <div className={styles.editorialNote}>
                <p className={styles.noteLabel}>Serving suggestion</p>
                <p>{recipe.servingSuggestion}</p>
              </div>
            )}

            {recipe.publicNotes && (
              <div className={styles.editorialNote}>
                <p className={styles.noteLabel}>Notes</p>
                <p>{recipe.publicNotes}</p>
              </div>
            )}

            {recipe.storageNotes && (
              <div className={styles.editorialNote}>
                <p className={styles.noteLabel}>Storage</p>
                <p>{recipe.storageNotes}</p>
              </div>
            )}

            {recipe.reheatingNotes && (
              <div className={styles.editorialNote}>
                <p className={styles.noteLabel}>Reheating</p>
                <p>{recipe.reheatingNotes}</p>
              </div>
            )}

            {recipe.nutritionNotes && (
              <div className={styles.editorialNote}>
                <p className={styles.noteLabel}>Nutrition note</p>
                <p>{recipe.nutritionNotes}</p>
              </div>
            )}

            {isAdmin && (
              <div className={styles.privateNote}>
                <label htmlFor="private-notes">Private notes</label>
                <textarea
                  id="private-notes"
                  onChange={(event) => setPrivateNotesDraft(event.target.value)}
                  placeholder="What would you change next time?"
                  value={privateNotesDraft}
                />
                <div className={styles.privateNoteActions}>
                  <p>Only visible when you are signed in.</p>
                  <button
                    disabled={saving}
                    onClick={() =>
                      void updatePersonal({
                        privateNotes: privateNotesDraft.trim()
                          ? privateNotesDraft
                          : null,
                      })
                    }
                    type="button"
                  >
                    {saving ? "Saving…" : "Save note"}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </article>
    </main>
  );
}

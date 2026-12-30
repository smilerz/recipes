import html
import re
import secrets
from gettext import gettext as _

import markdown as md
import nh3
from jinja2 import TemplateSyntaxError, UndefinedError
from jinja2.exceptions import SecurityError
from jinja2.sandbox import SandboxedEnvironment
from markdown.extensions.tables import TableExtension

from cookbook.helper.mdx_attributes import MarkdownFormatExtension
from cookbook.helper.mdx_urlize import UrlizeExtension

# what bleach.clean() allowed when called without arguments
DEFAULT_ALLOWED_TAGS = {'a', 'abbr', 'acronym', 'b', 'blockquote', 'code', 'em', 'i', 'li', 'ol', 'strong', 'ul'}


MAX_REPEAT_LENGTH = 10000  # longest string or list a step template may build by repeating one


class LimitedSandboxedEnvironment(SandboxedEnvironment):
    """sandbox that also refuses to build a huge string or list with the * operator (range() is capped by the sandbox itself)"""
    intercepted_binops = frozenset(['*'])

    def call_binop(self, context, operator, left, right):
        if operator == '*':
            for sequence, count in ((left, right), (right, left)):
                if isinstance(sequence, (str, bytes, list, tuple)) and isinstance(count, int) and len(sequence) * count > MAX_REPEAT_LENGTH:
                    raise SecurityError(f'repeating this {type(sequence).__name__} would make it longer than {MAX_REPEAT_LENGTH}')
        return super().call_binop(context, operator, left, right)


DEFAULT_ALLOWED_ATTRIBUTES = {'a': ['href', 'title'], 'abbr': ['title'], 'acronym': ['title']}
ALLOWED_URL_SCHEMES = {'http', 'https', 'mailto'}


def clean_html(text, tags=None, attributes=None, attribute_validators=None):
    """Sanitize an HTML fragment against an allow-list.

    :param tags: allowed tag names (default: basic inline formatting)
    :param attributes: {tag or "*": [allowed attribute names]}
    :param attribute_validators: {tag: {attribute: fn(value) -> bool}}, an allowed attribute is dropped if its validator rejects the value
    """
    if tags is None:
        tags, attributes = DEFAULT_ALLOWED_TAGS, DEFAULT_ALLOWED_ATTRIBUTES
    tags = set(tags)
    allowed = {tag: set(names) for tag, names in (attributes or {}).items()}
    # nh3 allows `title` and `lang` on every tag unless "*" is given explicitly
    allowed.setdefault('*', set())
    validators = attribute_validators or {}

    def attribute_filter(tag, attribute, value):
        validator = validators.get(tag, {}).get(attribute)
        if validator is not None and not validator(value):
            return None
        return value

    return nh3.clean(
        text,
        tags=tags,
        attributes=allowed,
        attribute_filter=attribute_filter,
        url_schemes=ALLOWED_URL_SCHEMES,
        link_rel=None,
        clean_content_tags={'script', 'style'} - tags,
    )


def _resolve_unit_name(ingredient):
    """Return the appropriate unit name (singular or plural) for an ingredient."""
    if not ingredient.unit:
        return ""
    if ingredient.no_amount:
        return str(ingredient.unit)
    if ingredient.unit.plural_name in (None, ""):
        return str(ingredient.unit)
    if ingredient.amount == 1:
        return str(ingredient.unit)
    return ingredient.unit.plural_name


def _resolve_food_name(ingredient):
    """Return the appropriate food name (singular or plural) for an ingredient."""
    if not ingredient.food:
        return ""
    if ingredient.no_amount:
        return str(ingredient.food)
    if ingredient.food.plural_name in (None, ""):
        return str(ingredient.food)
    if ingredient.amount == 1:
        return str(ingredient.food)
    return ingredient.food.plural_name


def _plural_name_tag(singular, plural_name, amount, no_amount):
    """Build a <plural-name> Vue component tag for reactive pluralization.

    Returns a static string if no plural_name exists, otherwise a reactive tag.
    """
    if plural_name in (None, ""):
        return html.escape(singular)

    try:
        amount_val = float(amount)
    except (ValueError, TypeError):
        amount_val = 0.0

    return (
        f"<plural-name"
        f' singular="{html.escape(singular)}"'
        f' plural="{html.escape(plural_name)}"'
        f" v-bind:amount='{amount_val}'"
        f" v-bind:factor='ingredient_factor'"
        f" :no-amount='{'true' if no_amount else 'false'}'"
        f"></plural-name>"
    )


class IngredientObject(object):
    amount = ""
    unit = ""
    food = ""
    note = ""
    numeric_amount = 0

    def __init__(self, ingredient):
        if ingredient.no_amount:
            self.amount = ""
        else:
            try:
                amount_val = float(ingredient.amount)
            except (ValueError, TypeError):
                amount_val = 0.0
            self.amount = f"<scalable-number v-bind:number='{amount_val}' v-bind:factor='ingredient_factor'></scalable-number>"
            self.numeric_amount = amount_val
        self.unit = clean_html(_resolve_unit_name(ingredient))
        if ingredient.food:
            if ingredient.food.plural_name in (None, ""):
                self.food = clean_html(_resolve_food_name(ingredient))
            else:
                self.food = _plural_name_tag(
                    str(ingredient.food),
                    ingredient.food.plural_name,
                    ingredient.amount,
                    ingredient.no_amount,
                )
        else:
            self.food = ""
        self.note = clean_html(str(ingredient.note))

    def __str__(self):
        ingredient = self.amount
        if self.unit != "":
            ingredient += f' {self.unit}'
        return f'{ingredient} {self.food}'


def render_instructions(step):  # TODO deduplicate markdown cleanup code
    instructions = step.instruction

    allowed_tags = [
        "h1", "h2", "h3", "h4", "h5", "h6",
        "b", "i", "strong", "em", "tt",
        "p", "br",
        "span", "div", "blockquote", "code", "pre", "hr",
        "ul", "ol", "li", "dd", "dt",
        "img",
        "a",
        "sub", "sup",
        'pre', 'table', 'td', 'tr', 'th', 'tbody', 'thead',
    ]

    allowed_attributes = {
        "*": ["id", "class", 'width', 'height'],
        "img": ["src", "alt", "title"],
        "a": ["href", "alt", "title"],
    }

    # The quantity and plural tags the template produces must survive the cleaning below while the same tags typed by a user must not.
    # Ours are therefore swapped for a placeholder (unguessable, it carries a random value made for this render) and put back after the clean.
    nonce = secrets.token_hex(8)
    trusted_tags = {}

    def trust(tag):
        placeholder = f'zq{nonce}n{len(trusted_tags)}q'
        # every value in these tags is a float or already html.escape'd, so the only quotes left are the attribute delimiters
        trusted_tags[placeholder] = tag.replace("'", '"')
        return placeholder

    # parse markdown
    instructions = md.markdown(
        instructions,
        extensions=[
            'markdown.extensions.fenced_code', 'markdown.extensions.sane_lists', 'markdown.extensions.nl2br', TableExtension(),
            UrlizeExtension(), MarkdownFormatExtension()
        ]
    )

    # prepare template context
    ingredients = []

    for i in step.ingredients.all():
        ingredient = IngredientObject(i)
        if ingredient.amount:
            ingredient.amount = trust(ingredient.amount)
        if ingredient.food.startswith('<plural-name'):
            ingredient.food = trust(ingredient.food)
        ingredients.append(ingredient)

    def scale(number):
        try:
            number_val = float(number)
        except (ValueError, TypeError):
            number_val = 0.0
        return trust(f"<scalable-number v-bind:number='{number_val}' v-bind:factor='ingredient_factor'></scalable-number>")

    # compile template
    try:
        env = LimitedSandboxedEnvironment()
        instructions = env.from_string(instructions).render(ingredients=ingredients, scale=scale)
    except TemplateSyntaxError:
        return _('Could not parse template code.') + ' Error: Template Syntax broken'
    except TypeError:
        return _('Could not parse template code.') + ' Error: Unsupported types'
    except UndefinedError:
        return _('Could not parse template code.') + ' Error: Undefined Error'
    except SecurityError:
        return _('Could not parse template code.') + ' Error: Security Error'
    except Exception:
        return _('Could not parse template code.') + ' Error generating template.'

    # the one cleaning, of the finished HTML
    instructions = clean_html(instructions, allowed_tags, allowed_attributes)

    # remove any left over { }
    instructions = instructions.replace('{', '')
    instructions = instructions.replace('}', '')

    return re.sub(rf'zq{nonce}n\d+q', lambda match: trusted_tags.get(match.group(0), ''), instructions)

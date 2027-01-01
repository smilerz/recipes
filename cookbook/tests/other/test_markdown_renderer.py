import os

from django_scopes import scopes_disabled

from cookbook.helper.template_helper import render_instructions
from cookbook.tests.factories import FoodFactory, IngredientFactory, StepFactory, UnitFactory

TEST_DATA = os.path.join(os.path.dirname(__file__), 'test_data')


def _read(name):
    with open(os.path.join(TEST_DATA, name), 'r', encoding='utf-8') as f:
        return f.read()


def test_the_instructions_of_a_step_render_to_the_committed_html(space_1):
    """The whole output of the cleaning step, for markdown, template injections and typed scalable-number tags, against a file that is committed.
    A missing file fails the test (it is never written from the result). Change the file only when the new output is what is wanted."""
    with scopes_disabled():
        step = StepFactory(instruction=_read('test_markdown_base'), ingredients__count=0, space=space_1)
        step.ingredients.add(IngredientFactory(amount=1.5, food=FoodFactory(name='apple', plural_name='apples', space=space_1),
                                               unit=UnitFactory(name='kg', plural_name='kg', space=space_1), note='fresh', space=space_1))
        result = render_instructions(step)

    assert result == _read('test_markdown_rendered')


def test_an_ftps_address_becomes_a_link_to_that_address():
    import markdown

    from cookbook.helper.mdx_urlize import UrlizeExtension

    html = markdown.markdown('ftps://example.com/a', extensions=[UrlizeExtension()])

    assert 'href="ftps://example.com/a"' in html

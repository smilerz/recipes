import io
import json

import pytest
from django.contrib import auth
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import transaction
from django.db.utils import IntegrityError
from django.test.client import BOUNDARY, MULTIPART_CONTENT, encode_multipart
from django.urls import reverse
from django_scopes import scopes_disabled
from PIL import Image

from cookbook.models import RecipeImage


def _jpeg_bytes():
    buf = io.BytesIO()
    Image.new('RGB', (2, 2), 'red').save(buf, 'JPEG')
    return buf.getvalue()


LIST_URL = 'api:recipeimage-list'
DETAIL_URL = 'api:recipeimage-detail'


@pytest.fixture()
def img_1(space_1, u1_s1, recipe_1_s1):
    return RecipeImage.objects.create(
        recipe=recipe_1_s1,
        file='recipes/test.jpg',
        is_primary=True,
        order=0,
        created_by=auth.get_user(u1_s1),
        space=space_1,
    )


def test_recipe_image_from_primary_recipeimage(u1_s1, space_1, recipe_1_s1):
    """RecipeSerializer exposes image + image_crop_data from the primary
    RecipeImage, not the legacy Recipe.image column (pattern-014 clean cut)."""
    user = auth.get_user(u1_s1)
    crop = {'x': 10, 'y': 20, 'width': 50, 'height': 50}
    with scopes_disabled():
        recipe_1_s1.image = ''   # legacy column empty; only the gallery has an image
        recipe_1_s1.save()
        RecipeImage.objects.create(
            recipe=recipe_1_s1, file='recipes/primary.jpg', is_primary=True,
            order=0, crop_data=crop, created_by=user, space=space_1,
        )
    r = u1_s1.get(reverse('api:recipe-detail', args=[recipe_1_s1.id]))
    assert r.status_code == 200
    body = json.loads(r.content)
    assert 'primary.jpg' in (body['image'] or '')
    assert body['image_crop_data'] == crop


def test_recipe_overview_and_flat_image_from_primary(u1_s1, space_1, recipe_1_s1):
    """RecipeOverviewSerializer (list) and RecipeFlatSerializer (flat action)
    expose the primary RecipeImage via the derived image/image_crop_data keys."""
    user = auth.get_user(u1_s1)
    crop = {'x': 1, 'y': 2, 'width': 30, 'height': 40}
    with scopes_disabled():
        recipe_1_s1.image = ''
        recipe_1_s1.save()
        RecipeImage.objects.create(
            recipe=recipe_1_s1, file='recipes/overview.jpg', is_primary=True,
            order=0, crop_data=crop, created_by=user, space=space_1,
        )

    # list endpoint → RecipeOverviewSerializer
    body = json.loads(u1_s1.get(reverse('api:recipe-list')).content)
    match = next(r for r in body['results'] if r['id'] == recipe_1_s1.id)
    assert 'overview.jpg' in (match['image'] or '')
    assert match['image_crop_data'] == crop

    # flat action → RecipeFlatSerializer
    flat = json.loads(u1_s1.get(reverse('api:recipe-flat')).content)
    fmatch = next(r for r in flat if r['id'] == recipe_1_s1.id)
    assert 'overview.jpg' in (fmatch['image'] or '')
    assert fmatch['image_crop_data'] == crop


def test_only_one_primary_image_per_recipe(u1_s1, space_1, recipe_1_s1):
    """The DB constraint forbids two is_primary images on a single recipe."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        RecipeImage.objects.create(
            recipe=recipe_1_s1, file='recipes/a.jpg', is_primary=True,
            order=0, created_by=user, space=space_1,
        )
        with pytest.raises(IntegrityError):
            with transaction.atomic():
                RecipeImage.objects.create(
                    recipe=recipe_1_s1, file='recipes/b.jpg', is_primary=True,
                    order=1, created_by=user, space=space_1,
                )


def test_primary_image_fallback_determinism(u1_s1, space_1, recipe_1_s1):
    """With no image flagged primary, the serializer falls back to the first
    image by (order, pk) — deterministically, regardless of insertion order."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        recipe_1_s1.image = ''
        recipe_1_s1.save()
        # create higher-order first so pk order != desired order
        RecipeImage.objects.create(
            recipe=recipe_1_s1, file='recipes/second.jpg', is_primary=False,
            order=5, created_by=user, space=space_1,
        )
        RecipeImage.objects.create(
            recipe=recipe_1_s1, file='recipes/first.jpg', is_primary=False,
            order=1, created_by=user, space=space_1,
        )
    body = json.loads(u1_s1.get(reverse('api:recipe-detail', args=[recipe_1_s1.id])).content)
    assert 'first.jpg' in (body['image'] or '')


def test_api_patch_second_primary_demotes_first(u1_s1, space_1, recipe_1_s1, img_1):
    """PATCH-ing a second image primary must demote the first (perform_update
    reorder) rather than violate the constraint with a transient two-primaries."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        img2 = RecipeImage.objects.create(
            recipe=recipe_1_s1, file='recipes/b.jpg', is_primary=False,
            order=1, created_by=user, space=space_1,
        )
    r = u1_s1.patch(reverse(DETAIL_URL, args=[img2.id]), {'is_primary': True}, content_type='application/json')
    assert r.status_code == 200
    with scopes_disabled():
        primaries = list(RecipeImage.objects.filter(recipe=recipe_1_s1, is_primary=True))
        assert len(primaries) == 1
        assert primaries[0].id == img2.id


def test_api_create_second_primary_demotes_first(u1_s1, space_1, recipe_1_s1, img_1):
    """POST-ing a new primary image must demote the existing primary
    (perform_create reorder) rather than 500 on the constraint."""
    upload = SimpleUploadedFile('new.jpg', _jpeg_bytes(), content_type='image/jpeg')
    r = u1_s1.post(reverse(LIST_URL), {'recipe': recipe_1_s1.id, 'file': upload, 'is_primary': True})
    assert r.status_code == 201
    with scopes_disabled():
        assert RecipeImage.objects.filter(recipe=recipe_1_s1, is_primary=True).count() == 1


def test_primary_flag_preferred_over_order(u1_s1, space_1, recipe_1_s1):
    """A primary image with a higher order still wins over a non-primary lower-order one."""
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        recipe_1_s1.image = ''
        recipe_1_s1.save()
        RecipeImage.objects.create(
            recipe=recipe_1_s1, file='recipes/nonprimary.jpg', is_primary=False,
            order=0, created_by=user, space=space_1,
        )
        RecipeImage.objects.create(
            recipe=recipe_1_s1, file='recipes/primary.jpg', is_primary=True,
            order=9, created_by=user, space=space_1,
        )
    body = json.loads(u1_s1.get(reverse('api:recipe-detail', args=[recipe_1_s1.id])).content)
    assert 'primary.jpg' in (body['image'] or '')


def test_recipe_detail_exposes_images_gallery(u1_s1, space_1, recipe_1_s1):
    """RecipeSerializer exposes the full RecipeImage gallery as `images`, each entry
    carrying file, crop_data, is_primary and order (pattern-014 gallery)."""
    user = auth.get_user(u1_s1)
    crop = {'x': 10, 'y': 20, 'width': 50, 'height': 50}
    with scopes_disabled():
        RecipeImage.objects.create(
            recipe=recipe_1_s1, file='recipes/primary.jpg', is_primary=True,
            order=0, crop_data=crop, created_by=user, space=space_1,
        )
        RecipeImage.objects.create(
            recipe=recipe_1_s1, file='recipes/secondary.jpg', is_primary=False,
            order=1, created_by=user, space=space_1,
        )
    body = json.loads(u1_s1.get(reverse('api:recipe-detail', args=[recipe_1_s1.id])).content)
    assert 'images' in body
    assert len(body['images']) == 2
    primary = next(i for i in body['images'] if i['is_primary'])
    assert 'primary.jpg' in primary['file']
    assert primary['crop_data'] == crop
    assert {i['is_primary'] for i in body['images']} == {True, False}


def test_recipe_detail_images_empty_when_none(u1_s1, recipe_1_s1):
    """A recipe with no RecipeImage returns an empty `images` list (not null/missing)."""
    body = json.loads(u1_s1.get(reverse('api:recipe-detail', args=[recipe_1_s1.id])).content)
    assert body['images'] == []


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 200],
])
def test_list_permission(arg, request):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(LIST_URL)).status_code == arg[1]


def test_list_space(u1_s1, u1_s2, img_1):
    assert json.loads(u1_s1.get(reverse(LIST_URL)).content)['count'] == 1
    assert json.loads(u1_s2.get(reverse(LIST_URL)).content)['count'] == 0


def test_list_filter_by_recipe(u1_s1, img_1, recipe_2_s1, space_1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        RecipeImage.objects.create(
            recipe=recipe_2_s1,
            file='recipes/r2.jpg',
            is_primary=True,
            order=0,
            created_by=user,
            space=space_1,
        )

    url = reverse(LIST_URL) + f'?recipe={img_1.recipe_id}'
    results = json.loads(u1_s1.get(url).content)
    assert results['count'] == 1
    assert results['results'][0]['recipe'] == img_1.recipe_id


@pytest.mark.parametrize("arg", [
    ['a_u', 403],
    ['g1_s1', 403],
    ['u1_s1', 200],
    ['a1_s1', 200],
    ['u1_s2', 404],
])
def test_detail_permission(arg, request, img_1):
    c = request.getfixturevalue(arg[0])
    assert c.get(reverse(DETAIL_URL, args=[img_1.id])).status_code == arg[1]


def test_patch_crop_data(u1_s1, img_1):
    r = u1_s1.patch(
        reverse(DETAIL_URL, args=[img_1.id]),
        {'crop_data': {'x': 10, 'y': 20, 'width': 80, 'height': 60}},
        content_type='application/json',
    )
    assert r.status_code == 200
    assert json.loads(r.content)['crop_data'] == {'x': 10, 'y': 20, 'width': 80, 'height': 60}


def test_delete(u1_s1, img_1):
    r = u1_s1.delete(reverse(DETAIL_URL, args=[img_1.id]))
    assert r.status_code == 204
    with scopes_disabled():
        assert not RecipeImage.objects.filter(pk=img_1.id).exists()


def _image(recipe, user, space, name, order, is_primary):
    return RecipeImage.objects.create(recipe=recipe, file=f'recipes/{name}.jpg', is_primary=is_primary, order=order, created_by=user, space=space)


def test_delete_primary_makes_the_next_image_by_order_primary(u1_s1, space_1, recipe_1_s1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        primary = _image(recipe_1_s1, user, space_1, 'primary', 0, True)
        third = _image(recipe_1_s1, user, space_1, 'third', 7, False)
        second = _image(recipe_1_s1, user, space_1, 'second', 3, False)

    r = u1_s1.delete(reverse(DETAIL_URL, args=[primary.id]))

    assert r.status_code == 204
    with scopes_disabled():
        second.refresh_from_db()
        third.refresh_from_db()
        assert second.is_primary is True
        assert third.is_primary is False


def test_delete_non_primary_leaves_the_primary_alone(u1_s1, space_1, recipe_1_s1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        primary = _image(recipe_1_s1, user, space_1, 'primary', 5, True)
        earlier = _image(recipe_1_s1, user, space_1, 'earlier', 1, False)
        other = _image(recipe_1_s1, user, space_1, 'other', 2, False)

    r = u1_s1.delete(reverse(DETAIL_URL, args=[other.id]))

    assert r.status_code == 204
    with scopes_disabled():
        primary.refresh_from_db()
        earlier.refresh_from_db()
        assert primary.is_primary is True
        assert earlier.is_primary is False
        assert RecipeImage.objects.filter(recipe=recipe_1_s1).count() == 2


def test_delete_the_only_image_leaves_the_recipe_with_none(u1_s1, img_1, recipe_1_s1):
    r = u1_s1.delete(reverse(DETAIL_URL, args=[img_1.id]))

    assert r.status_code == 204
    with scopes_disabled():
        assert not RecipeImage.objects.filter(recipe=recipe_1_s1).exists()


def test_delete_primary_does_not_promote_an_image_of_another_recipe(u1_s1, space_1, recipe_1_s1, recipe_2_s1):
    user = auth.get_user(u1_s1)
    with scopes_disabled():
        primary = _image(recipe_1_s1, user, space_1, 'primary', 0, True)
        elsewhere = _image(recipe_2_s1, user, space_1, 'elsewhere', 0, False)

    u1_s1.delete(reverse(DETAIL_URL, args=[primary.id]))

    with scopes_disabled():
        elsewhere.refresh_from_db()
        assert elsewhere.is_primary is False


def test_cross_space_access_rejected(u1_s2, img_1):
    r = u1_s2.get(reverse(DETAIL_URL, args=[img_1.id]))
    assert r.status_code == 404


def _make_private(recipe):
    with scopes_disabled():
        recipe.private = True
        recipe.save()


def test_private_recipe_images_hidden_from_other_space_member(u1_s1, u2_s1, img_1, recipe_1_s1):
    # A different member of the SAME space who is neither owner nor shared must
    # not see the images of a private recipe.
    _make_private(recipe_1_s1)

    listed = json.loads(u2_s1.get(reverse(LIST_URL), {'recipe': recipe_1_s1.id}).content)
    assert img_1.id not in [i['id'] for i in listed['results']]

    assert u2_s1.get(reverse(DETAIL_URL, args=[img_1.id])).status_code == 404


def test_owner_still_sees_own_private_recipe_images(u1_s1, img_1, recipe_1_s1):
    # Positive control: the owner keeps access after the recipe goes private.
    _make_private(recipe_1_s1)

    listed = json.loads(u1_s1.get(reverse(LIST_URL), {'recipe': recipe_1_s1.id}).content)
    assert img_1.id in [i['id'] for i in listed['results']]
    assert u1_s1.get(reverse(DETAIL_URL, args=[img_1.id])).status_code == 200


def test_shared_user_sees_private_recipe_images(u1_s1, u2_s1, img_1, recipe_1_s1):
    # A user the recipe is explicitly shared with keeps access.
    with scopes_disabled():
        recipe_1_s1.private = True
        recipe_1_s1.shared.add(auth.get_user(u2_s1))
        recipe_1_s1.save()

    r = u2_s1.get(reverse(DETAIL_URL, args=[img_1.id]))
    assert r.status_code == 200
    assert json.loads(r.content)['id'] == img_1.id


def test_from_url_forbidden_on_inaccessible_private_recipe(u2_s1, img_1, recipe_1_s1):
    # from_url must not let a non-owner attach an image to a private recipe.
    _make_private(recipe_1_s1)
    r = u2_s1.post(
        reverse('api:recipeimage-from-url'),
        {'recipe': recipe_1_s1.id, 'image_url': 'http://example.com/x.jpg'},
        content_type='application/json',
    )
    assert r.status_code == 404
    with scopes_disabled():
        assert list(RecipeImage.objects.filter(recipe=recipe_1_s1).values_list('id', flat=True)) == [img_1.id]


# --- crop_data: a square crop of a non-square image legitimately extends past the edges ---

def test_crop_data_allows_out_of_bounds_square_crop(u1_s1, img_1):
    """Negative offsets and sizes >100% are valid (square crop of a wide image needs the full
    width -> the square extends above/below the image). Must be accepted, not 400'd."""
    crop = {'x': -50, 'y': -150, 'width': 100, 'height': 400}
    r = u1_s1.patch(reverse(DETAIL_URL, args=[img_1.id]),
                    {'crop_data': crop}, content_type='application/json')
    assert r.status_code == 200, r.content
    assert json.loads(r.content)['crop_data'] == crop


REFUSED_CROPS = {
    'zero width': ({'width': 0, 'height': 50}, 'crop_data width must be greater than 0.'),
    'negative height': ({'width': 50, 'height': -10}, 'crop_data height must be greater than 0.'),
    'x is text': ({'x': 'left', 'width': 50, 'height': 50}, 'crop_data x must be a number.'),
}


@pytest.mark.parametrize('crop, message', REFUSED_CROPS.values(), ids=list(REFUSED_CROPS))
def test_crop_data_that_is_not_valid_is_refused_and_the_stored_crop_stays(u1_s1, img_1, crop, message):
    url = reverse(DETAIL_URL, args=[img_1.id])
    kept = {'x': 10, 'y': 20, 'width': 50, 'height': 50}
    assert u1_s1.patch(url, {'crop_data': kept}, content_type='application/json').status_code == 200

    r = u1_s1.patch(url, {'crop_data': crop}, content_type='application/json')

    assert r.status_code == 400, r.content
    assert message in r.content.decode()
    assert json.loads(u1_s1.get(url).content)['crop_data'] == kept


def test_crop_data_clamps_abuse_magnitude(u1_s1, img_1):
    r = u1_s1.patch(reverse(DETAIL_URL, args=[img_1.id]),
                    {'crop_data': {'x': 999999, 'width': 50, 'height': 50}},
                    content_type='application/json')
    assert r.status_code == 200, r.content
    assert json.loads(r.content)['crop_data']['x'] == 1000  # clamped to the abuse-guard cap


def test_create_refused_for_a_private_recipe_the_user_cannot_see(u2_s1, img_1, recipe_1_s1):
    _make_private(recipe_1_s1)
    upload = SimpleUploadedFile('new.jpg', _jpeg_bytes(), content_type='image/jpeg')

    r = u2_s1.post(reverse(LIST_URL), {'recipe': recipe_1_s1.id, 'file': upload})

    assert r.status_code == 404
    with scopes_disabled():
        assert list(RecipeImage.objects.filter(recipe=recipe_1_s1).values_list('id', flat=True)) == [img_1.id]


def test_patch_cannot_move_an_image_onto_a_private_recipe_the_user_cannot_see(u2_s1, space_1, recipe_1_s1, recipe_2_s1):
    with scopes_disabled():
        mine = RecipeImage.objects.create(recipe=recipe_2_s1, file='recipes/mine.jpg', is_primary=False, order=0,
                                          created_by=auth.get_user(u2_s1), space=space_1)
    _make_private(recipe_1_s1)

    r = u2_s1.patch(reverse(DETAIL_URL, args=[mine.id]), {'recipe': recipe_1_s1.id}, content_type='application/json')

    assert r.status_code == 404
    with scopes_disabled():
        assert RecipeImage.objects.get(id=mine.id).recipe_id == recipe_2_s1.id


# ---------------------------------------------------------------------------------------------------------------------
# A direct upload is cleaned and rescaled like an image that comes from a web address (D47 Q021)
# ---------------------------------------------------------------------------------------------------------------------

def _jpeg_with_exif():
    exif = Image.Exif()
    exif[0x010F] = 'SecretCameraMaker'
    buf = io.BytesIO()
    Image.new('RGB', (40, 30), 'red').save(buf, 'JPEG', exif=exif)
    return buf.getvalue()


def _big_png():
    import os
    buf = io.BytesIO()
    Image.frombytes('RGB', (1800, 1200), os.urandom(1800 * 1200 * 3)).save(buf, 'PNG')
    return buf.getvalue()


def _stored_image(image_id):
    with scopes_disabled():
        image = RecipeImage.objects.get(pk=image_id)
        with image.file.open('rb') as f:
            return Image.open(io.BytesIO(f.read()))


def test_an_uploaded_photo_is_stored_without_its_exif(u1_s1, recipe_1_s1):
    upload = SimpleUploadedFile('photo.jpg', _jpeg_with_exif(), content_type='image/jpeg')

    r = u1_s1.post(reverse(LIST_URL), {'recipe': recipe_1_s1.id, 'file': upload})

    assert r.status_code == 201, r.content
    assert len(_stored_image(json.loads(r.content)['id']).getexif()) == 0


def test_a_replaced_file_is_stored_without_its_exif(u1_s1, img_1):
    upload = SimpleUploadedFile('photo.jpg', _jpeg_with_exif(), content_type='image/jpeg')

    r = u1_s1.patch(reverse(DETAIL_URL, args=[img_1.id]), encode_multipart(BOUNDARY, {'file': upload}), content_type=MULTIPART_CONTENT)

    assert r.status_code == 200, r.content
    assert len(_stored_image(img_1.id).getexif()) == 0


def test_a_large_uploaded_image_is_rescaled(u1_s1, recipe_1_s1):
    upload = SimpleUploadedFile('big.png', _big_png(), content_type='image/png')

    r = u1_s1.post(reverse(LIST_URL), {'recipe': recipe_1_s1.id, 'file': upload})

    assert r.status_code == 201, r.content
    assert _stored_image(json.loads(r.content)['id']).width == 1020


def test_a_small_uploaded_image_keeps_its_size(u1_s1, recipe_1_s1):
    upload = SimpleUploadedFile('small.jpg', _jpeg_with_exif(), content_type='image/jpeg')

    r = u1_s1.post(reverse(LIST_URL), {'recipe': recipe_1_s1.id, 'file': upload})

    assert r.status_code == 201, r.content
    assert _stored_image(json.loads(r.content)['id']).size == (40, 30)


def test_an_uploaded_image_that_is_cut_off_is_refused_with_400(u1_s1, recipe_1_s1):
    buf = io.BytesIO()
    Image.effect_noise((600, 600), 90).convert('RGB').save(buf, 'JPEG')
    cut = buf.getvalue()[:len(buf.getvalue()) // 2]
    upload = SimpleUploadedFile('cut.jpg', cut, content_type='image/jpeg')

    r = u1_s1.post(reverse(LIST_URL), {'recipe': recipe_1_s1.id, 'file': upload})

    assert r.status_code == 400, r.content
    with scopes_disabled():
        assert not RecipeImage.objects.filter(recipe=recipe_1_s1, file__contains='cut').exists()

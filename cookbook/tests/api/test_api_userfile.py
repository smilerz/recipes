import json

import pytest
from django.contrib import auth
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test.client import BOUNDARY, MULTIPART_CONTENT, encode_multipart
from django.urls import reverse
from django_scopes import scopes_disabled

from cookbook.models import Step, UserFile

LIST_URL = 'api:userfile-list'
DETAIL_URL = 'api:userfile-detail'


def _make_file(filename):
    return SimpleUploadedFile(filename, b'x', content_type='text/plain')


# UserFileViewSet extended StandardFilterModelViewSet (bare icontains) — fuzzy-matching UAT batch
# swapped it onto FuzzyFilterMixin for real search.
def test_query_param_filters_by_name(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    match = UserFile.objects.create(name='Sodium Chart', file=_make_file('m.txt'), created_by=user, space=space_1)
    other = UserFile.objects.create(name='Fiber Chart', file=_make_file('o.txt'), created_by=user, space=space_1)

    names = [e['name'] for e in json.loads(u1_s1.get(reverse(LIST_URL), {'query': 'Sodium'}).content)['results']]

    assert match.name in names
    assert other.name not in names


def test_ordering_name(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    UserFile.objects.create(name='zzz_file', file=_make_file('zzz.txt'), created_by=user, space=space_1)
    UserFile.objects.create(name='aaa_file', file=_make_file('aaa.txt'), created_by=user, space=space_1)

    asc = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?ordering=name').content)
    assert asc['results'][0]['name'] == 'aaa_file'

    desc = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?ordering=-name').content)
    assert desc['results'][0]['name'] == 'zzz_file'


def test_ordering_file_size_kb(u1_s1, space_1):
    """Characterization: file_size_kb ordering (plain-field path, no Lower())."""
    user = auth.get_user(u1_s1)
    small = UserFile.objects.create(name='char_small', file=SimpleUploadedFile('s.txt', b'x' * 1000), created_by=user, space=space_1)
    large = UserFile.objects.create(name='char_large', file=SimpleUploadedFile('l.txt', b'x' * 9000), created_by=user, space=space_1)

    asc = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?ordering=file_size_kb').content)
    ids_asc = [r['id'] for r in asc['results']]
    assert ids_asc.index(small.id) < ids_asc.index(large.id)

    desc = json.loads(u1_s1.get(f'{reverse(LIST_URL)}?ordering=-file_size_kb').content)
    ids_desc = [r['id'] for r in desc['results']]
    assert ids_desc.index(large.id) < ids_desc.index(small.id)


def test_crop_data_write_and_read(u1_s1, space_1):
    """crop_data is writable via PATCH and readable back (#42 restoration:
    Food/avatar image crop-position support dropped during a chain rebaseline).
    UserFileViewSet only accepts multipart (file uploads), so crop_data goes
    over the wire as a JSON-encoded string, same as a real upload form."""
    user = auth.get_user(u1_s1)
    uf = UserFile.objects.create(name='cropped', file=_make_file('c.txt'), created_by=user, space=space_1)

    body = encode_multipart(BOUNDARY, {'crop_data': json.dumps({'x': 10, 'y': 20, 'width': 50, 'height': 50})})
    r = u1_s1.patch(reverse(DETAIL_URL, args=[uf.id]), body, content_type=MULTIPART_CONTENT)
    assert r.status_code == 200
    assert json.loads(r.content)['crop_data'] == {'x': 10, 'y': 20, 'width': 50, 'height': 50}

    assert json.loads(u1_s1.get(reverse(DETAIL_URL, args=[uf.id])).content)['crop_data'] == {'x': 10, 'y': 20, 'width': 50, 'height': 50}


def test_crop_data_update_via_json_patch(u1_s1, space_1):
    """The recrop editor (updateUserFileCropData in useFileApi.ts) sends a plain
    JSON PATCH with only crop_data - no file, so it can't go through multipart.
    UserFileViewSet only accepted MultiPartParser, so this path 415'd for every
    UserFileField consumer (avatar recrop, space logo recrop, food image recrop),
    not just food images (#42)."""
    user = auth.get_user(u1_s1)
    uf = UserFile.objects.create(name='cropped', file=_make_file('c.txt'), created_by=user, space=space_1)

    r = u1_s1.patch(reverse(DETAIL_URL, args=[uf.id]), {'crop_data': {'x': 5, 'y': 5, 'width': 90, 'height': 90}},
                    content_type='application/json')
    assert r.status_code == 200
    assert json.loads(r.content)['crop_data'] == {'x': 5, 'y': 5, 'width': 90, 'height': 90}


def test_crop_data_rejects_unknown_fields(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    uf = UserFile.objects.create(name='cropped', file=_make_file('c.txt'), created_by=user, space=space_1)

    body = encode_multipart(BOUNDARY, {'crop_data': json.dumps({'bogus': 1})})
    r = u1_s1.patch(reverse(DETAIL_URL, args=[uf.id]), body, content_type=MULTIPART_CONTENT)
    assert r.status_code == 400
    assert 'Unknown crop_data fields: bogus' in r.content.decode()
    uf.refresh_from_db()
    assert uf.crop_data is None


def test_crop_data_field_has_openapi_schema_override():
    """Regression guard: extend_schema_field only takes effect when applied
    to a Field CLASS (CropDataField), not a wrapped instance - DRF's
    Field.__deepcopy__ silently drops instance-level overrides when the
    serializer builds its bound fields. Without this, crop_data quietly
    reverts to an untyped `any` in the generated OpenAPI schema/client with
    no test failure anywhere, which is exactly what happened before this
    fix (see anyToJSON regression)."""
    from drf_spectacular.drainage import has_override

    from cookbook.serializer import CropDataField, UserFileSerializer

    field = UserFileSerializer().fields['crop_data']
    assert isinstance(field, CropDataField)
    assert has_override(field, 'field')


def test_delete_userfile_referenced_by_step_is_blocked(u1_s1, space_1):
    """A user file attached to a recipe step is PROTECTed: deleting it must
    return a clean 4xx (403), not a 500, and the file must survive."""
    user = auth.get_user(u1_s1)
    uf = UserFile.objects.create(name='attached', file=_make_file('a.txt'), created_by=user, space=space_1)
    Step.objects.create(space=space_1, file=uf)

    r = u1_s1.delete(reverse(DETAIL_URL, args=[uf.id]))
    assert r.status_code == 403

    # delete was blocked (not a 500 / partial); the file is still retrievable
    assert u1_s1.get(reverse(DETAIL_URL, args=[uf.id])).status_code == 200


def test_crop_data_rejects_a_boolean_as_a_number(u1_s1, space_1):
    user = auth.get_user(u1_s1)
    uf = UserFile.objects.create(name='cropped', file=_make_file('c.txt'), created_by=user, space=space_1)

    body = encode_multipart(BOUNDARY, {'crop_data': json.dumps({'x': True, 'y': 0, 'width': 50, 'height': 50})})
    r = u1_s1.patch(reverse(DETAIL_URL, args=[uf.id]), body, content_type=MULTIPART_CONTENT)

    assert r.status_code == 400
    uf.refresh_from_db()
    assert uf.crop_data is None


@pytest.fixture
def media(settings, tmp_path):
    """Uploads land in a temporary folder, not in the real media root."""
    settings.MEDIA_ROOT = str(tmp_path)
    return tmp_path


def _upload(client, name, size=10):
    return client.post(reverse(LIST_URL), {'name': 'uploaded', 'file': SimpleUploadedFile(name, b'x' * size)})


def _limit(space, megabytes):
    space.max_file_storage_mb = megabytes
    space.save()


def _count(space):
    with scopes_disabled():
        return UserFile.objects.filter(space=space).count()


@pytest.mark.parametrize('name', ['menu.pdf', 'MENU.PDF', 'sheet.xlsx', 'photo.jpg', 'clip.mov'])
def test_upload_of_an_allowed_type_is_stored_in_the_space_of_the_user(u1_s1, space_1, media, name):
    r = _upload(u1_s1, name)

    assert r.status_code == 201
    with scopes_disabled():
        stored = UserFile.objects.get(pk=json.loads(r.content)['id'])
    assert stored.space == space_1
    assert stored.created_by == auth.get_user(u1_s1)


@pytest.mark.parametrize('name', ['malware.exe', 'notes.txt', 'page.html', 'archive.zip', 'noextension'])
def test_upload_of_a_type_that_is_not_allowed_is_refused_and_stores_nothing(u1_s1, space_1, media, name):
    r = _upload(u1_s1, name)

    assert r.status_code == 400
    assert 'file type is not allowed' in r.content.decode()
    assert _count(space_1) == 0


def test_upload_is_refused_when_file_uploads_are_disabled_for_the_space(u1_s1, space_1, media):
    _limit(space_1, -1)

    r = _upload(u1_s1, 'menu.pdf')

    assert r.status_code == 400
    assert 'not enabled' in r.content.decode()
    assert _count(space_1) == 0


def test_upload_has_no_size_limit_when_the_space_limit_is_zero(u1_s1, space_1, media):
    _limit(space_1, 0)

    assert _upload(u1_s1, 'big.pdf', size=7_000_000).status_code == 201


def test_upload_over_the_space_limit_is_refused(u1_s1, space_1, media):
    _limit(space_1, 1)

    r = _upload(u1_s1, 'big.pdf', size=6_100_000)

    assert r.status_code == 400
    assert 'upload limit' in r.content.decode()
    assert _count(space_1) == 0


def test_upload_within_the_five_megabyte_allowance_over_the_limit_is_accepted(u1_s1, space_1, media):
    _limit(space_1, 1)

    assert _upload(u1_s1, 'big.pdf', size=5_900_000).status_code == 201


def test_upload_counts_the_files_the_space_already_holds(u1_s1, space_1, media):
    _limit(space_1, 1)
    assert _upload(u1_s1, 'first.pdf', size=3_000_000).status_code == 201

    assert _upload(u1_s1, 'fits.pdf', size=2_900_000).status_code == 201
    r = _upload(u1_s1, 'too_much.pdf', size=3_100_000)

    assert r.status_code == 400
    assert _count(space_1) == 2


def test_upload_does_not_count_the_files_of_another_space(u1_s1, u1_s2, space_1, space_2, media):
    _limit(space_1, 1)
    assert _upload(u1_s2, 'elsewhere.pdf', size=6_000_000).status_code == 201

    assert _upload(u1_s1, 'mine.pdf', size=5_900_000).status_code == 201


def test_replacing_the_file_of_a_userfile_checks_the_type_too(u1_s1, space_1, media):
    stored = json.loads(_upload(u1_s1, 'menu.pdf').content)['id']
    body = encode_multipart(BOUNDARY, {'file': SimpleUploadedFile('malware.exe', b'x')})

    r = u1_s1.patch(reverse(DETAIL_URL, args=[stored]), body, content_type=MULTIPART_CONTENT)

    assert r.status_code == 400
    assert 'file type is not allowed' in r.content.decode()


@pytest.mark.parametrize('client_name, status', [('a_u', 403), ('g1_s1', 403), ('u1_s1', 200), ('a1_s1', 200)])
def test_list_permission(client_name, status, request):
    assert request.getfixturevalue(client_name).get(reverse(LIST_URL)).status_code == status


def test_list_and_detail_show_only_the_files_of_the_space_of_the_caller(u1_s1, u1_s2, space_1, space_2, media):
    with scopes_disabled():
        mine = UserFile.objects.create(name='mine', file_size_kb=1, file=_make_file('mine.pdf'), created_by=auth.get_user(u1_s1), space=space_1)
        theirs = UserFile.objects.create(name='theirs', file_size_kb=1, file=_make_file('theirs.pdf'), created_by=auth.get_user(u1_s2), space=space_2)

    assert [f['id'] for f in json.loads(u1_s1.get(reverse(LIST_URL)).content)['results']] == [mine.id]
    assert [f['id'] for f in json.loads(u1_s2.get(reverse(LIST_URL)).content)['results']] == [theirs.id]
    assert u1_s1.get(reverse(DETAIL_URL, args=[theirs.id])).status_code == 404
    assert u1_s1.delete(reverse(DETAIL_URL, args=[theirs.id])).status_code == 404
    with scopes_disabled():
        assert UserFile.objects.filter(id=theirs.id).exists()


def test_a_file_nobody_uses_can_be_deleted(u1_s1, space_1, media):
    with scopes_disabled():
        file = UserFile.objects.create(name='spare', file_size_kb=1, file=_make_file('spare.pdf'), created_by=auth.get_user(u1_s1), space=space_1)

    assert u1_s1.delete(reverse(DETAIL_URL, args=[file.id])).status_code == 204
    with scopes_disabled():
        assert not UserFile.objects.filter(id=file.id).exists()


def test_download_gives_a_zip_of_a_file_of_the_own_space_and_nothing_for_another_space(u1_s1, u1_s2, space_1, media):
    import io
    from zipfile import ZipFile
    with scopes_disabled():
        mine = UserFile.objects.create(name='menu', file_size_kb=1, file=_make_file('menu.txt'), created_by=auth.get_user(u1_s1), space=space_1)

    ok = u1_s1.get(reverse('api_download_file', args=[mine.id]))

    assert ok.status_code == 200
    assert ok['Content-Disposition'] == 'attachment; filename="menu.zip"'
    assert ZipFile(io.BytesIO(ok.content)).read(ZipFile(io.BytesIO(ok.content)).namelist()[0]) == b'x'
    assert u1_s2.get(reverse('api_download_file', args=[mine.id])).status_code == 400


def test_a_user_file_without_a_file_can_be_saved(u1_s1, space_1):
    user_file = UserFile.objects.create(name='empty', created_by=auth.get_user(u1_s1), space=space_1)

    with scopes_disabled():
        assert UserFile.objects.filter(pk=user_file.pk).exists()


def test_a_crop_change_of_a_user_file_whose_file_is_gone_from_disk_is_saved(u1_s1, space_1):
    user_file = UserFile.objects.create(name='gone', file=_make_file('gone.txt'), created_by=auth.get_user(u1_s1), space=space_1)
    user_file.file.storage.delete(user_file.file.name)

    r = u1_s1.patch(reverse(DETAIL_URL, args=[user_file.id]), {'crop_data': {'x': 1, 'y': 1, 'width': 50, 'height': 50}}, content_type='application/json')

    assert r.status_code == 200

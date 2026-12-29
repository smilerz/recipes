from io import BytesIO

from PIL import Image

from cookbook.helper.image_processing import rescale_image_jpeg, strip_image_meta


def jpeg_with_orientation_6(width=100, height=50):
    img = Image.new('RGB', (width, height), (255, 0, 0))
    exif = Image.Exif()
    exif[0x0112] = 6  # rotate 90 degrees clockwise to display
    buffer = BytesIO()
    img.save(buffer, 'JPEG', exif=exif)
    buffer.seek(0)
    return buffer


def test_resized_jpeg_with_exif_orientation_6_comes_out_rotated():
    result = Image.open(rescale_image_jpeg(jpeg_with_orientation_6(100, 50), base_width=50))
    # 100x50 landscape rotated upright is 50x100 portrait
    assert result.size[1] > result.size[0]


def test_stripped_jpeg_with_exif_orientation_6_comes_out_rotated():
    result = Image.open(strip_image_meta(jpeg_with_orientation_6(100, 50), 'JPEG'))
    assert result.size == (50, 100)
